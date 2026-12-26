import { expect, test as base, type Page } from "@playwright/test";
import { createMockApi } from "../src/api/mock-api.ts";
import { ApiError, type NomosApi } from "../src/api/nomos-api.ts";

/** Same rule as support.ts (no console errors), except the 412 that these tests provoke on purpose. */
const test = base.extend<{ cleanConsole: void }>({
  cleanConsole: [async ({ page }, use) => {
    const errors: string[] = [];
    page.on("console", (m) => { if (m.type() === "error" && !m.text().includes("412")) errors.push(m.text()); });
    page.on("pageerror", (e) => errors.push(e.message));
    await use();
    expect(errors).toEqual([]);
  }, { auto: true }],
});

/** The browser talks to the real HTTP adapter; the routes it needs are answered by `mock`, so a change "elsewhere" is a direct call to it. */
async function serve(page: Page, mock: NomosApi, configured = true) {
  // An installation with no agent token opens the first-run guide: these tests are about the screens after it.
  if (configured) await mock.agents.create("Claude", "secret");
  const hits = new Map<string, number>();
  await page.route("**/readyz", (route) => route.fulfill({ json: { build: "e2e", commit: "e2e", database: "ok" } }));
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace("/api/v1", "");
    hits.set(path, (hits.get(path) ?? 0) + 1);
    const [, , id, area, number, action] = path.split("/");
    const body = request.postDataJSON() as Record<string, unknown> | null;
    const revision = Number((request.headers()["if-match"] ?? "").replaceAll('"', ""));
    const key = request.headers()["idempotency-key"] ?? "";
    const post = request.method() === "POST";
    try {
      let json: unknown;
      if (path === "/projects") json = post ? await mock.projects.create(body as never, key) : await mock.projects.list();
      else if (path === "/default-workflow") json = await mock.workflows.getDefault();
      else if (path === "/connector-projects") json = await mock.projects.available();
      else if (path === "/connector") json = await mock.system.connect(body as never);
      else if (path === "/agents" && post) json = await mock.agents.create((body as { name: string }).name, (body as { password: string }).password);
      else if (path === "/system") json = await mock.system.status();
      else if (path === "/template") json = await mock.template.get();
      else if (path === "/retention") json = await mock.retention.get();
      else if (path === "/template-usage") json = await mock.usage.list();
      else if (path === "/agents") json = await mock.agents.list();
      else if (path.startsWith("/agents/") && area === "login") json = await mock.agents.setLogin(id, body as never);
      else if (area === "workflow-versions" && action === "publish") json = await mock.workflows.publish(id, Number(number), (body as { release: string }).release, revision);
      else if (area === "workflow-versions" && action === "activate") json = await mock.activations.activate(id, { version: Number(number), revision }, key);
      else if (area === "workflow-versions" && !number) json = post ? await mock.workflows.createDraft(id, (body as { document: never }).document, (body as { basedOn: number }).basedOn) : await mock.workflows.versions(id);
      else if (area === "workflow-versions" && request.method() === "DELETE") json = await mock.workflows.deleteVersion(id, Number(number));
      else if (area === "workflow-versions" && request.method() === "PATCH") json = await mock.workflows.rename(id, Number(number), (body as { name: string }).name);
      else if (area === "workflow-versions") json = await mock.workflows[action === "in-force" ? "saveInForce" : "saveDraft"](id, Number(number), body as never, revision);
      else if (area === "actors") json = request.method() === "PUT" ? await mock.actors.save(id, { ...(body as object), revision } as never) : await mock.actors.get(id);
      else if (area === "drift") json = await mock.activations.drift(id);
      else if (area === "statuses") json = await mock.projects.statuses(id);
      else if (area === "story-statuses") json = await mock.projects.storyStatuses(id);
      else if (area === "audit-events") json = await mock.audit.list(id, { ...Object.fromEntries(url.searchParams), limit: Number(url.searchParams.get("limit") ?? 50) } as never);
      else return route.fulfill({ status: 404, json: { title: "No route" } });
      await route.fulfill({ json });
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      await route.fulfill({ status: error.problem.status, contentType: "application/problem+json", json: error.problem });
    }
  });
  return hits;
}

const tick = (page: Page, ms = 5000) => page.clock.runFor(ms);
const decisions = (page: Page) => page.getByText("Actors changed");
const actorsElsewhere = async (mock: NomosApi) => {
  const directory = await mock.actors.get("gpt-only");
  await mock.actors.save("gpt-only", { ...directory, defaults: { ...directory.defaults, task: null } });
};
const renameElsewhere = async (mock: NomosApi, name: string) => {
  const draft = (await mock.workflows.versions("gpt-only")).find((v) => v.number === 3)!;
  await mock.workflows.saveDraft("gpt-only", 3, { ...draft.document, states: draft.document.states.map((s) => (s.id === "done" ? { ...s, name } : s)) }, draft.revision);
};

test("Overview and Audit show a decision made elsewhere, with no reload", async ({ page }) => {
  const mock = createMockApi("normal");
  await serve(page, mock);
  await page.clock.install();
  await page.goto("/#/overview/gpt-only");
  await expect(page.getByText("v2 active")).toBeVisible();
  await expect(decisions(page)).toHaveCount(0);

  const draft = (await mock.workflows.versions("gpt-only")).find((v) => v.number === 3)!;
  await mock.activations.activate("gpt-only", { version: 3, revision: draft.revision }, "elsewhere");
  await tick(page);
  await expect(page.getByText("v3 active")).toBeVisible();
  await expect(page.getByText("Workflow v3 activated").first()).toBeVisible();

  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Audit" }).click();
  await expect(decisions(page)).toHaveCount(0);
  await actorsElsewhere(mock);
  await tick(page);
  await expect(decisions(page)).toHaveCount(1);
});

test("an open form is not touched by a change elsewhere, and saving shows the conflict", async ({ page }) => {
  const mock = createMockApi("normal");
  await serve(page, mock);
  await page.clock.install();
  await page.goto("/#/actors/gpt-only");
  await page.getByRole("button", { name: "+ Actor" }).click();
  const dialog = page.getByRole("dialog", { name: "Add actor" });
  await dialog.getByLabel("Taiga account").fill("newcomer");

  await actorsElsewhere(mock);
  await tick(page, 15_000);
  await expect(dialog.getByLabel("Taiga account")).toHaveValue("newcomer");

  await dialog.getByRole("button", { name: "Add actor" }).click();
  await expect(page.getByText("This was saved elsewhere after you opened it.")).toBeVisible();
});

test("an untouched editor takes a newer draft made elsewhere", async ({ page }) => {
  const mock = createMockApi("normal");
  await serve(page, mock);
  await page.clock.install();
  await page.goto("/#/workflow/gpt-only");
  const status = page.getByRole("status", { name: "Save status" });
  await expect(status).toHaveText("");
  await expect(page.getByLabel("State Done", { exact: true })).toBeVisible();

  await renameElsewhere(mock, "Shipped");
  await tick(page);
  await expect(page.getByText("Updated with a change made elsewhere")).toBeVisible();
  await expect(page.getByLabel("State Shipped", { exact: true })).toBeVisible();
  await expect(status).toHaveText("");
});

test("an editor with unsaved work keeps it and shows the conflict", async ({ page }) => {
  const mock = createMockApi("normal");
  await serve(page, mock);
  await page.clock.install();
  await page.goto("/#/workflow/gpt-only");
  await expect(page.getByLabel("State Done", { exact: true })).toBeVisible();

  await renameElsewhere(mock, "Shipped");
  await page.getByLabel("State To Do", { exact: true }).click();
  const name = page.getByRole("region", { name: "Inspector" }).getByLabel("Name");
  await name.fill("Backlog");
  await name.press("Enter");
  await tick(page, 1000);
  await expect(page.getByRole("alert").filter({ hasText: "Someone else changed this draft" })).toBeVisible();
  await tick(page, 15_000);
  await expect(page.getByLabel("State Backlog", { exact: true })).toBeVisible();
  await expect(page.getByText("Updated with a change made elsewhere")).toHaveCount(0);
});

test("Connectors, Projects and Config never read their static data again by themselves", async ({ page }) => {
  const mock = createMockApi("normal");
  const hits = await serve(page, mock);
  await page.clock.install();
  const still = () => ["/system", "/template", "/agents"].map((p) => hits.get(p) ?? 0);
  await page.goto("/#/connectors");
  for (const [link, name] of [["Connectors", "Connector: Taiga"], ["Projects", "Project template"], ["Config", "Database"]]) {
    await page.getByRole("link", { name: link, exact: true }).click();
    await expect(page.getByRole("region", { name })).toBeVisible();
    await page.waitForLoadState("networkidle");
    const [read, projects] = [still(), hits.get("/projects")!];
    await tick(page, 15_000);
    await expect.poll(() => hits.get("/projects")).toBeGreaterThan(projects);
    expect(still()).toEqual(read);
  }
});

test("A fresh NOMOS guides through Connector, agent token and project, and resumes where it stopped", async ({ page }) => {
  const mock = createMockApi("fresh");
  await serve(page, mock, false);
  await page.goto("/");
  const guide = page.getByRole("region", { name: "First run setup" });
  await expect(guide.getByRole("heading", { name: "Step 1 of 3: Connect your Connector" })).toBeVisible();

  await guide.getByLabel("Address").fill("https://taiga.example.com");
  await guide.getByLabel("Account").fill("nomos");
  await guide.getByLabel("Password").fill("secret");
  await guide.getByRole("button", { name: "Test and save" }).click();
  await expect(guide.getByRole("heading", { name: "Step 2 of 3: Create the token of the first agent" })).toBeVisible();

  // Leaving in the middle and coming back continues at the first missing step.
  await page.reload();
  await expect(guide.getByRole("heading", { name: "Step 2 of 3: Create the token of the first agent" })).toBeVisible();
  await guide.getByRole("button", { name: "+ Token" }).click();
  await page.getByLabel("Taiga account").fill("Claude");
  await page.getByLabel("Password").fill("secret");
  await page.getByRole("button", { name: "Validate and create token" }).click();
  await expect(page.getByRole("textbox", { name: "Command for Claude Code" })).toHaveValue(/claude mcp add .*\/mcp --header "Authorization: Bearer nomos_/);
  await page.getByRole("button", { name: "Done" }).click();
  await expect(guide.getByRole("heading", { name: "Step 3 of 3: Create or import the first project" })).toBeVisible();

  await guide.getByRole("button", { name: "+ Project" }).click();
  await page.getByLabel("Name").fill("First");
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(guide).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Workflow" })).toBeVisible();
  expect((await mock.agents.list()).length).toBe(1);
});

test("A configured NOMOS never opens the guide", async ({ page }) => {
  await serve(page, createMockApi("normal"));
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
  await expect(page.getByRole("region", { name: "First run setup" })).toHaveCount(0);
});

test("An existing project ends the guide even with no agent token", async ({ page }) => {
  await serve(page, createMockApi("normal"), false);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
  await expect(page.getByRole("region", { name: "First run setup" })).toHaveCount(0);
});

test("An existing project with the Connector down never opens the guide", async ({ page }) => {
  const mock = createMockApi("normal");
  const status = mock.system.status;
  mock.system.status = async () => ({ ...(await status()), connector: { ...(await status()).connector, status: "down" as const } });
  await serve(page, mock, false);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
  await expect(page.getByRole("region", { name: "First run setup" })).toHaveCount(0);
});
