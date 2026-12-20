import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "node:test";
import { TEMPLATE_CATALOG } from "@nomos/shared";
import { createConnectorSettings } from "../dist/connectors/settings.js";
import { createTaigaConnector } from "../dist/connectors/taiga/connector.js";
import { taigaProjectSource } from "../dist/connectors/taiga/projects.js";
import { migrate } from "../dist/db/migrate.js";
import { createNomosServer } from "../dist/server.js";
import { createUseCases } from "../dist/use-cases.js";
import { handleApi } from "../dist/api.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { needsDatabase, withDatabase } from "./support/pg.ts";
import { memoryTaiga } from "./support/taiga.ts";

process.env.NOMOS_SECRET_KEY ??= Buffer.alloc(32, 7).toString("base64");

const setup = async (pool: Parameters<typeof createUseCases>[0]) => {
  await migrate(pool);
  const { client } = memoryTaiga();
  return { client, use: createUseCases(pool, taigaProjectSource(async () => client), createConnectorSettings(pool, "taiga")) };
};
const draft = { id: "task-description", type: "description", name: "Task Description", version: "2.0.0", text: "**Goal**\nSay it.\n\n**Proof**\nShow it." };

test("the library is born with the files, and a published version never changes", needsDatabase, () => withDatabase(async (pool) => {
  const { use } = await setup(pool);
  const born = await use.templates.library();
  assert.equal(born.versions.length, TEMPLATE_CATALOG.length);
  assert.deepEqual(born.cards, { epic: null, story: "story-description", task: "task-description", issue: null });
  const before = born.versions.filter((v) => v.id === "task-description");

  const after = await use.templates.publish(draft);
  assert.deepEqual(after.versions.filter((v) => v.id === "task-description" && v.version !== "2.0.0"), before);
  assert.deepEqual(after.versions.find((v) => v.version === "2.0.0")?.fieldRules.Goal, { requirement: "required_allow_none", instructions: "Say it." });
  for (const version of ["2.0.0", "1.9.9"]) await assert.rejects(use.templates.publish({ ...draft, version }), { code: "template-version-taken" });
  await assert.rejects(use.templates.publish({ ...draft, id: "other" }), { code: "template-name-taken" });
  await assert.rejects(use.templates.publish({ ...draft, version: "3.0.0", text: "no heading" }), { code: "invalid-template" });

  assert.equal((await use.templates.setStartsRound("task-description", { startsRound: true })).versions.every((v) => v.id !== "task-description" || v.startsRound), true);
  await assert.rejects(use.templates.setStartsRound("nothing", { startsRound: true }), { code: "template-not-found" });
  await assert.rejects(use.templates.setCards({ ...born.cards, task: "implementation-blueprint" }), { code: "template-not-found" });
  assert.deepEqual((await use.templates.setCards({ ...born.cards, story: null })).cards.story, null);
  // A restart reads what was saved, and fills nothing again.
  assert.equal((await use.templates.library()).versions.length, TEMPLATE_CATALOG.length + 1);
}));

test("headings are the ones a card or an artifact can actually have", needsDatabase, () => withDatabase(async (pool) => {
  const { use } = await setup(pool);
  await use.templates.library();
  // A bold line inside fenced code is an example, not a section; the spaces inside the marks are not part of the name.
  await use.templates.publish({ ...draft, text: "** Goal **\nSay it.\n```\n**Example**\n```\n**Proof**\nShow it." });
  assert.deepEqual((await use.templates.cardSections()).task, ["Goal", "Proof"]);
  // A workflow refuses a section name above 60 characters, so the library does too.
  await assert.rejects(use.templates.publish({ ...draft, version: "3.0.0", text: `**${"a".repeat(61)}**\nx` }), { code: "invalid-template" });
}));

test("two people publishing the same number: one wins", needsDatabase, () => withDatabase(async (pool) => {
  const { use } = await setup(pool);
  await use.templates.library();
  const results = await Promise.allSettled([use.templates.publish(draft), use.templates.publish(draft)]);
  assert.deepEqual(results.map((r) => r.status).sort(), ["fulfilled", "rejected"]);
}));

test("the card tools ask for the headings of the chosen description", needsDatabase, () => withDatabase(async (pool) => {
  const { use, client } = await setup(pool);
  await use.templates.publish(draft);
  const create = async (description: string) => {
    const mcp = new Client({ name: "test", version: "1" });
    const [near, far] = InMemoryTransport.createLinkedPair();
    await Promise.all([createNomosServer([createTaigaConnector(client, await use.templates.cardSections())], use).connect(far), mcp.connect(near)]);
    return mcp.callTool({ name: "taiga_tasks_create", arguments: { project: 1, subject: "s", description } });
  };
  assert.match(JSON.stringify(await create("**Purpose**\nx")), /Goal, Proof/);
  assert.doesNotMatch(JSON.stringify(await create("**Goal**\nx\n\n**Proof**\ny")), /description must have/);
  await use.templates.setCards({ epic: null, story: null, task: null, issue: null });
  assert.doesNotMatch(JSON.stringify(await create("anything")), /description must have/);
}));

test("the API reads, publishes and chooses", needsDatabase, () => withDatabase(async (pool) => {
  const { use } = await setup(pool);
  const server = createServer((req, res) => void handleApi(use, new URL(req.url!, "http://x").pathname, req, res));
  await new Promise<void>((done) => server.listen(0, done));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/v1`;
  const send = async (method: string, path: string, body?: unknown) => {
    const res = await fetch(base + path, { method, ...(body !== undefined && { body: JSON.stringify(body), headers: { "content-type": "application/json" } }) });
    return { status: res.status, body: await res.json() };
  };
  try {
    assert.equal((await send("GET", "/templates")).status, 200);
    assert.equal((await send("POST", "/templates", draft)).status, 201);
    assert.equal((await send("POST", "/templates", draft)).status, 409);
    assert.equal((await send("PUT", "/templates/task-description/starts-round", { startsRound: true })).status, 200);
    assert.equal((await send("PUT", "/card-templates", { epic: null, story: null, task: null, issue: null })).body.cards.task, null);
    assert.equal((await send("DELETE", "/templates/task-description/versions/2.0.0")).status, 200);
    assert.equal((await send("DELETE", "/templates/task-description")).status, 200);
    assert.equal((await send("DELETE", "/templates/task-description")).status, 404);
  } finally {
    server.close();
  }
}));

test("Task and Story cards follow a chosen description other than the one NOMOS ships, also after a restart", needsDatabase, () => withDatabase(async (pool) => {
  const { use } = await setup(pool);
  await use.templates.publish({ ...draft, id: "our-story", name: "Our story", version: "1.0.0", text: "**Need**\nSay it." });
  await use.templates.publish({ ...draft, id: "our-task", name: "Our task", version: "1.0.0", text: "**Change**\nSay it." });
  await use.templates.setCards({ epic: null, story: "our-story", task: "our-task", issue: null });
  const { use: restarted } = await setup(pool);
  const { story, task } = (await restarted.templates.library()).cards;
  assert.deepEqual([story, task], ["our-story", "our-task"]);
  const sections = await restarted.templates.cardSections();
  assert.deepEqual([sections.story, sections.task], [["Need"], ["Change"]]);
}));

test("delete removes the rows: one version, or the whole template, which leaves its card type as None", needsDatabase, () => withDatabase(async (pool) => {
  const { use } = await setup(pool);
  await use.templates.publish(draft);
  await use.templates.setStartsRound("task-description", { startsRound: true });
  const count = async (table: string) => (await pool.query(`SELECT 1 FROM ${table} WHERE id = 'task-description'`)).rowCount;

  const one = await use.templates.remove("task-description", "2.0.0");
  assert.equal(one.versions.some((v) => v.version === "2.0.0" && v.id === "task-description"), false);
  assert.equal(one.cards.task, "task-description");
  await assert.rejects(use.templates.remove("task-description", "2.0.0"), { code: "template-not-found" });

  const gone = await use.templates.remove("task-description");
  assert.equal(gone.versions.some((v) => v.id === "task-description"), false);
  assert.equal(gone.cards.task, null);
  assert.deepEqual([await count("template_versions"), await count("template_rounds")], [0, 0]);
  assert.equal((await use.templates.cardSections()).task, null);
  await assert.rejects(use.templates.remove("task-description"), { code: "template-not-found" });
}));

test("an emptied library stays empty, also after a restart", needsDatabase, () => withDatabase(async (pool) => {
  const { use } = await setup(pool);
  for (const id of new Set((await use.templates.library()).versions.map((v) => v.id))) await use.templates.remove(id);
  const { use: restarted } = await setup(pool);
  assert.deepEqual(await restarted.templates.library(), { versions: [], cards: { epic: null, story: null, task: null, issue: null } });
}));
