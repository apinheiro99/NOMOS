import type { Server } from "node:http";
import type { Page } from "@playwright/test";
import { createConnectorSettings } from "../../server/dist/connectors/settings.js";
import { taigaProjectSource } from "../../server/dist/connectors/taiga/projects.js";
import { migrate } from "../../server/dist/db/migrate.js";
import { createPool } from "../../server/dist/db/project-lock.js";
import { parseNomosHttpConfig, startNomosHttpServer } from "../../server/dist/http.js";
import { createUseCases } from "../../server/dist/use-cases.js";
import { createTestDatabase } from "../../server/tests/support/pg.ts";
import { memoryTaiga } from "../../server/tests/support/taiga.ts";
import { expect, test } from "./support.ts";

// Workflow and Templates from the browser down to the tables: the real server on a throwaway database, only Taiga is in memory.
// Skipped on a machine without DATABASE_URL; in CI it runs anyway, so a missing service cannot pass unnoticed.
test.skip(!process.env.DATABASE_URL && !process.env.CI, "DATABASE_URL is not set: this test needs a PostgreSQL server");
test.describe.configure({ mode: "serial" });

const BLUEPRINT = "implementation-blueprint";
let db: Awaited<ReturnType<typeof createTestDatabase>>;
let pool: ReturnType<typeof createPool>;
let server: Server;
let base: string;
let projectId: string;
let useCases: ReturnType<typeof createUseCases>;

test.beforeAll(async () => {
  process.env.NOMOS_SECRET_KEY ??= Buffer.alloc(32, 7).toString("base64");
  db = await createTestDatabase();
  pool = createPool(db.url);
  await migrate(pool);
  const { client } = memoryTaiga();
  useCases = createUseCases(pool, taigaProjectSource(async () => client), createConnectorSettings(pool, "taiga"));
  await useCases.templates.get();
  projectId = (await useCases.projects.create({ name: "Shop", start: "template" }, "database-spec", "test")).id;
  const config = parseNomosHttpConfig({ NOMOS_HTTP_PORT: "0", DATABASE_URL: db.url });
  server = await startNomosHttpServer(config, undefined, () => pool.query("SELECT 1"), useCases);
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});

test.afterAll(async () => {
  server?.closeAllConnections();
  server?.close();
  await pool?.end();
  await db?.drop();
});

const saved = async (page: Page) => {
  const pill = page.locator("header").getByRole("status", { name: "Save status" });
  await expect(pill).toHaveText("Saving…");
  await expect(pill).toHaveText("");
};
const rows = async (sql: string, values: unknown[] = []) => (await pool.query(sql, values)).rows;
const bodies = () => rows("SELECT version, body FROM template_versions WHERE id = $1 ORDER BY version", [BLUEPRINT]);
const draftDocument = async () => (await rows("SELECT revision, document FROM workflow_versions WHERE project_id = $1 AND number = 1", [projectId]))[0];
const pinnedIn = (document: { artifacts: { templateId?: string; version: string }[] }) => document.artifacts.filter((a) => a.templateId === BLUEPRINT);
/** The template entry the rule To Do -> In Progress asks for, and who answers it. */
async function ruleArtifact() {
  const { document } = await draftDocument();
  const state = (name: string) => document.states.find((s: { name: string }) => s.name === name).id;
  const rule = document.transitions.find((t: { from: string; to: string }) => t.from === state("To Do") && t.to === state("In Progress"));
  const id = rule.guards.find((g: { pill: string }) => g.pill === "artifact-required").params.artifact;
  const answeredBy = document.artifacts.filter((a: { answers: string[] }) => a.answers.includes(id)).map((a: { id: string }) => a.id).sort();
  return { entry: document.artifacts.find((a: { id: string }) => a.id === id), answeredBy };
}

async function openRule(page: Page) {
  await page.goto(`${base}/#/workflow/${projectId}`);
  await page.locator(".react-flow").first().getByLabel("Transition To Do to In Progress", { exact: true }).focus();
  await page.keyboard.press("Enter");
  return page.getByRole("region", { name: "Inspector" });
}

test("a rename from the screen reaches the database and publishes no version", async ({ page }) => {
  const before = await bodies();
  await page.goto(`${base}/#/templates`);
  await expect(page.getByRole("heading", { level: 2, name: "Implementation Blueprint" })).toBeVisible();
  await expect(page.getByText("Demo data")).toHaveCount(0);
  const name = page.getByRole("textbox", { name: "Name" });
  await name.fill("Delivery Blueprint");
  await name.press("Enter");
  await saved(page);
  await page.reload();
  await expect(page.getByRole("button", { name: "Delivery Blueprint", exact: true })).toBeVisible();
  expect(await bodies()).toEqual(before);
  expect(await rows("SELECT DISTINCT name FROM template_versions WHERE id = $1", [BLUEPRINT])).toEqual([{ name: "Delivery Blueprint" }]);
});

test("the draft keeps the pinned version when a newer one is published, and only a reference is stored", async ({ page }) => {
  const [held] = pinnedIn((await draftDocument()).document);
  const before = await bodies();
  const asked = await ruleArtifact();
  expect(asked.entry).toEqual(held);
  expect(asked.answeredBy.length).toBeGreaterThan(0);

  await page.goto(`${base}/#/templates`);
  await page.getByRole("button", { name: "Delivery Blueprint", exact: true }).click();
  await page.locator("details.text-box > summary").click();
  await page.getByRole("region", { name: "Delivery Blueprint" }).locator(".live").click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type(" Newer words.");
  const publish = page.getByRole("button", { name: /^Publish \d/ });
  const newer = (await publish.textContent())!.replace("Publish", "").trim();
  await publish.click();
  await expect(page.getByRole("button", { name: `${newer} latest` })).toBeVisible();
  const after = await bodies();
  expect(after.filter((v) => v.version !== newer)).toEqual(before);
  expect(after.find((v) => v.version === newer)!.body).toContain("Newer words.");

  const inspector = await openRule(page);
  const version = inspector.getByRole("combobox", { name: "Version" });
  await expect(version).toHaveValue(held.version);
  expect(pinnedIn((await draftDocument()).document)).toEqual([held]);

  // Only a choice of the person moves the rule, and it survives a reload as a reference.
  await version.selectOption(newer);
  await saved(page);
  await page.reload();
  await expect((await openRule(page)).getByRole("combobox", { name: "Version" })).toHaveValue(newer);
  const chosen = await ruleArtifact();
  expect(Object.keys(chosen.entry).sort()).toEqual(["answers", "id", "templateId", "version"]);
  expect(chosen.entry.version).toBe(newer);
  // The other rules keep their version, and whoever answered the old entry answers the new one too.
  expect(pinnedIn((await draftDocument()).document)).toContainEqual(held);
  expect(chosen.answeredBy).toEqual(asked.answeredBy);

  await (await openRule(page)).getByRole("combobox", { name: "Version" }).selectOption(held.version);
  await saved(page);
  expect((await ruleArtifact()).entry).toEqual(held);
});

test("a reference the library does not hold is refused and nothing is written", async ({ page }) => {
  const stored = await draftDocument();
  const url = `${base}/api/v1/projects/${projectId}/workflow-versions`;
  const list: { number: number; document: { artifacts: { templateId?: string }[] } }[] = await (await page.request.get(url)).json();
  const { document } = list.find((v) => v.number === 1)!;
  const artifacts = document.artifacts.map((a) => (a.templateId === BLUEPRINT ? { ...a, version: "99.0.0" } : a));
  const res = await page.request.put(`${url}/1`, { data: { ...document, artifacts }, headers: { origin: base, "if-match": `"${stored.revision}"` } });
  expect(res.status()).toBe(422);
  expect(await draftDocument()).toEqual(stored);
});

test("the version put in force keeps the pinned template", async ({ page }) => {
  const { entry: held } = await ruleArtifact();
  await page.goto(`${base}/#/workflow/${projectId}`);
  await page.getByRole("button", { name: "Publish 1.0.0" }).click();
  await page.getByRole("combobox", { name: "In force" }).selectOption({ label: "v1.0.0" });
  const plan = page.getByRole("dialog");
  await plan.getByRole("button", { name: "Put in force" }).click();
  await expect(plan).toHaveCount(0);
  expect((await (await page.request.get(`${base}/api/v1/projects/${projectId}`)).json()).activeVersion).toBe(1);
  expect((await ruleArtifact()).entry).toEqual(held);

  // And the move itself asks for that version, not the newer one the library now holds.
  const move = await useCases.simulate(projectId, { from: "To Do", to: "In Progress", actor: "gpt", owner: "gpt", itemType: "task", version: 1 });
  expect(JSON.stringify(move)).toContain(`Needs the artifact Delivery Blueprint ${held.version}.`);
});

test("#200: rules and instructions published from the screen are read back from the database", async ({ page }) => {
  await page.goto(`${base}/#/templates`);
  await page.getByRole("button", { name: "Copy as new template" }).click();
  const title = page.getByRole("heading", { level: 2, name: "Delivery Blueprint copy" });
  await expect(title).toBeVisible();
  const own = async () => rows("SELECT version, field_rules, agent_instructions FROM template_versions WHERE name = 'Delivery Blueprint copy' ORDER BY published_at");
  await expect.poll(async () => (await own()).length).toBe(1);
  await page.locator("summary", { hasText: "Agent Instructions" }).click();
  await page.locator("summary", { hasText: "Template Settings" }).click();
  await page.getByRole("combobox", { name: "Risks / traps", exact: true }).selectOption({ label: "Required" });
  await page.getByRole("textbox", { name: "Agent Instructions" }).fill("AUTHOR_ONLY_200");
  // A publication that fails keeps what was written. The answer is unreadable, so the browser logs nothing of its own.
  await page.route("**/api/v1/templates/*/versions", (route) => (route.request().method() === "POST" ? route.fulfill({ status: 200, contentType: "application/json", body: "{}" }) : route.continue()));
  await page.getByRole("button", { name: "Publish 1.0.1" }).click();
  await expect(page.getByRole("button", { name: "Publish 1.0.1" })).toBeEnabled();
  await expect(page.getByRole("textbox", { name: "Agent Instructions" })).toHaveValue("AUTHOR_ONLY_200");
  expect((await own()).length).toBe(1);
  await page.unroute("**/api/v1/templates/*/versions");
  await page.getByRole("button", { name: "Publish 1.0.1" }).click();
  await expect.poll(async () => (await own()).map((r) => r.version)).toEqual(["1.0.0", "1.0.1"]);
  const [first, second] = await own();
  expect(first.field_rules["Risks / traps"].requirement).toBe("required_allow_none");
  expect(second.field_rules["Risks / traps"].requirement).toBe("required");
  expect(second.agent_instructions).toBe("AUTHOR_ONLY_200");

  await page.reload();
  await page.getByRole("button", { name: "Delivery Blueprint copy", exact: true }).click();
  await page.locator("summary", { hasText: "Agent Instructions" }).click();
  await expect(page.getByRole("textbox", { name: "Agent Instructions" })).toHaveValue("AUTHOR_ONLY_200");
  await page.getByRole("combobox", { name: "Compare with" }).selectOption("1.0.0");
  await page.locator("details.text-box > summary").click();
  await expect(page.locator(".live.diff")).toBeVisible();
  await page.getByRole("button", { name: "× Stop comparing" }).click();
  await page.getByRole("button", { name: /^1\.0\.0/ }).click();
  await expect(page.getByRole("textbox", { name: "Agent Instructions" })).toHaveAttribute("readonly", "");

  await page.getByRole("button", { name: "Delete template" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete template" }).click();
  await expect.poll(async () => (await own()).length).toBe(0);
});
