import { cardText, TASK_SECTIONS as TASK } from "./support/builders.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createNomosServer } from "../dist/server.js";
import { createTaigaConnector } from "../dist/connectors/taiga/connector.js";
import { descriptionField } from "../dist/connectors/taiga/tools/description.js";

function fakeClient() {
  const calls = [];
  return {
    calls,
    async getAll(path, params) { return this.get(path, params); },
    async get(path, params) {
      calls.push(["GET", path, params]);
      return { ok: true, path, params: params ?? null };
    },
    async getPage(path, params) {
      return { data: await this.get(path, params), headers: new Headers(this.pageHeaders ?? {}) };
    },
    async post(path, body) {
      calls.push(["POST", path, body]);
      return { ok: true, path, body: body ?? null };
    },
    async patch(path, body) {
      calls.push(["PATCH", path, body]);
      return { ok: true, path, body: body ?? null };
    },
    async delete(path, params) {
      calls.push(["DELETE", path, params]);
      return null;
    },
  };
}

async function connected(fake) {
  const server = createNomosServer([createTaigaConnector(fake)]);
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "nomos-taiga-tools", version: "1" });
  await Promise.all([server.connect(a), client.connect(b)]);
  return client;
}

test("search routes project/text to Taiga /search", async () => {
  const fake = fakeClient();
  const client = await connected(fake);
  const result = await client.callTool({ name: "taiga_search", arguments: { project: 49, text: "nomos" } });
  assert.deepEqual(fake.calls, [["GET", "/search", { project: 49, text: "nomos" }]]);
  assert.match(result.content[0].text, /"ok":true/);
  await client.close();
});

test("resolver project preserves Taiga resolver contract", async () => {
  const fake = fakeClient();
  const client = await connected(fake);
  await client.callTool({ name: "taiga_resolver_project", arguments: { project: "nomos" } });
  assert.deepEqual(fake.calls, [["GET", "/resolver", { project: "nomos" }]]);
  await client.close();
});

test("users get routes to the exact user endpoint", async () => {
  const fake = fakeClient();
  const client = await connected(fake);
  await client.callTool({ name: "taiga_users_get", arguments: { id: 7 } });
  assert.deepEqual(fake.calls, [["GET", "/users/7", undefined]]);
  await client.close();
});


test("wiki create preserves Taiga /wiki POST semantics", async () => {
  const fake = fakeClient();
  const client = await connected(fake);
  await client.callTool({ name: "taiga_wiki_create", arguments: { project: 49, slug: "architecture", content: "NOMOS" } });
  assert.deepEqual(fake.calls, [["POST", "/wiki", { project: 49, slug: "architecture", content: "NOMOS" }]]);
  await client.close();
});

test("timeline user preserves route and pagination params", async () => {
  const fake = fakeClient();
  const client = await connected(fake);
  await client.callTool({ name: "taiga_timeline_user", arguments: { user_id: 7, page: 2 } });
  assert.deepEqual(fake.calls, [["GET", "/timeline/user/7", { page: 2 }]]);
  await client.close();
});

test("webhook create preserves Taiga write payload", async () => {
  const fake = fakeClient();
  const client = await connected(fake);
  await client.callTool({ name: "taiga_webhooks_create", arguments: { project: 49, name: "nomos", url: "https://hooks.example.com/nomos", key: "placeholder-key" } });
  assert.deepEqual(fake.calls, [["POST", "/webhooks", { project: 49, name: "nomos", url: "https://hooks.example.com/nomos", key: "placeholder-key" }]]);
  await client.close();
});


test("roles list preserves Taiga role filtering", async () => {
  const fake = fakeClient();
  const client = await connected(fake);
  await client.callTool({ name: "taiga_roles_list", arguments: { project: 49 } });
  assert.deepEqual(fake.calls, [["GET", "/roles", { project: 49 }]]);
  await client.close();
});

test("memberships list preserves project/role filters", async () => {
  const fake = fakeClient();
  const client = await connected(fake);
  await client.callTool({ name: "taiga_memberships_list", arguments: { project: 49, role: 3 } });
  assert.deepEqual(fake.calls, [["GET", "/memberships", { project: 49, role: 3 }]]);
  await client.close();
});

test("task status list preserves Taiga status endpoint", async () => {
  const fake = fakeClient();
  const client = await connected(fake);
  await client.callTool({ name: "taiga_task_statuses_list", arguments: { project: 49 } });
  assert.deepEqual(fake.calls, [["GET", "/task-statuses", { project: 49 }]]);
  await client.close();
});

test("project export preserves exporter endpoint", async () => {
  const fake = fakeClient();
  const client = await connected(fake);
  await client.callTool({ name: "taiga_project_export", arguments: { id: 49 } });
  assert.deepEqual(fake.calls, [["GET", "/exporter/49", undefined]]);
  await client.close();
});


test("custom attribute list remains a direct Taiga capability", async () => {
  const fake = fakeClient();
  const client = await connected(fake);
  await client.callTool({ name: "taiga_task_custom_attributes_list", arguments: { project: 49 } });
  assert.deepEqual(fake.calls, [["GET", "/task-custom-attributes", { project: 49 }]]);
  await client.close();
});


test("project create is pure Taiga CRUD with no legacy profile/policy side effect", async () => {
  const fake = fakeClient();
  const client = await connected(fake);
  await client.callTool({ name: "taiga_projects_create", arguments: { name: "NOMOS", is_epics_activated: true } });
  assert.deepEqual(fake.calls, [["POST", "/projects", { name: "NOMOS", is_epics_activated: true }]]);
  await client.close();
});

test("project get by slug preserves Taiga lookup semantics", async () => {
  const fake = fakeClient();
  const client = await connected(fake);
  await client.callTool({ name: "taiga_projects_get_by_slug", arguments: { slug: "nomos" } });
  assert.deepEqual(fake.calls, [["GET", "/projects/by_slug", { slug: "nomos" }]]);
  await client.close();
});

test("work-item list/get routes are exposed by the NOMOS Taiga Connector", async () => {
  const fake = fakeClient();
  const client = await connected(fake);
  await client.callTool({ name: "taiga_epics_get", arguments: { id: 1 } });
  await client.callTool({ name: "taiga_userstories_get", arguments: { id: 2 } });
  await client.callTool({ name: "taiga_tasks_get", arguments: { id: 3 } });
  await client.callTool({ name: "taiga_issues_get", arguments: { id: 4 } });
  assert.deepEqual(fake.calls.map((c) => c.slice(0, 2)), [
    ["GET", "/epics/1"],
    ["GET", "/userstories/2"],
    ["GET", "/tasks/3"],
    ["GET", "/issues/4"],
  ]);
  await client.close();
});

test("storyless task creation is native Taiga CRUD and still receives UUIDv7 identity", async () => {
  const calls = [];
  let attrs = {};
  const fake = {
    async post(path, body) {
      calls.push(["POST", path, body]);
      if (path === "/tasks") return { id: 300, project: 49, subject: body.subject };
      if (path === "/task-custom-attributes") return { id: 7, name: "UUID" };
      throw new Error(`unexpected POST ${path}`);
    },
    async getAll(path, params) { return this.get(path, params); },
    async get(path, params) {
      calls.push(["GET", path, params]);
      if (path === "/task-custom-attributes") return [{ id: 7, name: "UUID" }];
      if (path === "/tasks/custom-attributes-values/300") return { version: 1, attributes_values: attrs };
      throw new Error(`unexpected GET ${path}`);
    },
    async patch(path, body) {
      calls.push(["PATCH", path, body]);
      if (path === "/tasks/custom-attributes-values/300") {
        attrs = body.attributes_values;
        return { version: 2, attributes_values: attrs };
      }
      throw new Error(`unexpected PATCH ${path}`);
    },
  };
  const client = await connected(fake);
  const result = await client.callTool({ name: "taiga_tasks_create", arguments: { project: 49, subject: "Standalone", description: cardText() } });
  assert.ok(calls.some(([method, path]) => method === "POST" && path === "/tasks"));
  const body = JSON.parse(result.content[0].text);
  assert.equal(body.identity, "complete");
  assert.match(body.uuid, /^[0-9a-f-]{36}$/i);
  await client.close();
});

test("history read is native and actor-independent", async () => {
  const fake = fakeClient();
  const client = await connected(fake);
  await client.callTool({ name: "taiga_task_history", arguments: { id: 3 } });
  assert.deepEqual(fake.calls, [["GET", "/history/task/3", { page: undefined }]]);
  await client.close();
});

test("milestone close flag is a native Connector update, not legacy merge policy", async () => {
  const fake = fakeClient();
  const client = await connected(fake);
  await client.callTool({ name: "taiga_milestones_update", arguments: { id: 9, closed: true } });
  assert.deepEqual(fake.calls, [["PATCH", "/milestones/9", { closed: true }]]);
  await client.close();
});

test("a list that fits one page answers the plain rows, a cut one says has_more and the next page is asked", async () => {
  const fake = fakeClient();
  const client = await connected(fake);
  const short = await client.callTool({ name: "taiga_tasks_list", arguments: { project: 49 } });
  assert.match(short.content[0].text, /^\{"ok":true/);
  fake.pageHeaders = { "x-pagination-next": "https://taiga.example/api/v1/tasks?page=2" };
  const cut = JSON.parse((await client.callTool({ name: "taiga_tasks_list", arguments: { project: 49 } })).content[0].text);
  assert.deepEqual([cut.page, cut.has_more, cut.next_page], [1, true, 2]);
  fake.pageHeaders = {};
  const last = JSON.parse((await client.callTool({ name: "taiga_userstories_list", arguments: { project: 49, page: 2 } })).content[0].text);
  assert.deepEqual([last.page, last.has_more, last.next_page], [2, false, null]);
  assert.deepEqual(fake.calls.at(-1), ["GET", "/userstories", { project: 49, page: 2 }]);
  await client.close();
});

const STORY = ["Goal", "Context", "Scope", "Acceptance Criteria", "Dependencies"];
const writes = (fake) => fake.calls.filter(([method]) => method !== "GET");

test("task descriptions keep their Task refs resolved before Taiga persistence", async () => {
  const calls = [];
  let createdAttrs = {};
  const existingUuid = "0190aaaa-0000-7000-8000-000000000874";
  const fake = {
    async post(path, body) {
      calls.push(["POST", path, body]);
      if (path === "/tasks") return { id: 300, project: 49, subject: body.subject };
      if (path === "/task-custom-attributes") return { id: 7, name: "UUID" };
      throw new Error(`unexpected POST ${path}`);
    },
    async getAll(path, params) { return this.get(path, params); },
    async get(path, params) {
      calls.push(["GET", path, params]);
      if (path === "/tasks/by_ref") return { id: 1874, project: 49, ref: params.ref };
      if (path === "/task-custom-attributes") return [{ id: 7, name: "UUID" }];
      if (path === "/tasks/custom-attributes-values/1874") return { attributes_values: { 7: existingUuid } };
      if (path === "/tasks/custom-attributes-values/300") return { version: 1, attributes_values: createdAttrs };
      throw new Error(`unexpected GET ${path}`);
    },
    async patch(path, body) {
      calls.push(["PATCH", path, body]);
      if (path === "/tasks/custom-attributes-values/300") { createdAttrs = body.attributes_values; return { version: 2, attributes_values: createdAttrs }; }
      throw new Error(`unexpected PATCH ${path}`);
    },
  };
  const client = await connected(fake);
  await client.callTool({ name: "taiga_tasks_create", arguments: { project: 49, subject: "New", description: cardText("Do it after Task #874.") } });
  const create = calls.find(([method, path]) => method === "POST" && path === "/tasks");
  assert.equal(create[2].description, cardText(`Do it after Task ${existingUuid} (#874).`));
  await client.close();
});

test("a Task or Story description that breaks its contract is refused before any write, and a valid one is written once", async () => {
  const fake = fakeClient();
  const client = await connected(fake);
  const call = async (name, args) => client.callTool({ name, arguments: args });
  const text = (r) => r.content[0].text;
  const none = cardText().replace("**Purpose**\nText.", "**Purpose**\nNone.");
  const bad = [
    ["taiga_tasks_create", { project: 49, subject: "A" }],
    ["taiga_tasks_create", { project: 49, subject: "A", description: "" }],
    ["taiga_tasks_create", { project: 49, subject: "A", description: cardText("x", STORY) }],
    ["taiga_tasks_create", { project: 49, subject: "A", description: cardText().replace("**Context**", "Context") }],
    ["taiga_tasks_create", { project: 49, subject: "A", description: cardText().replace("Text.\n\n**Context**", "\n\n**Context**") }],
    ["taiga_tasks_update", { id: 5, version: 1, description: cardText("x", TASK.slice(1)) }],
    ["taiga_userstories_create", { project: 49, subject: "S", description: cardText() }],
    ["taiga_userstories_create", { project: 49, subject: "S" }],
    ["taiga_userstories_update", { id: 5, version: 1, description: cardText("x", [...STORY].reverse()) }],
  ];
  for (const [name, args] of bad) {
    const reply = await call(name, args);
    // A missing argument is refused by the schema, a wrong one by the contract: either way nothing reaches Taiga.
    assert.equal(reply.isError, true, `${name} ${JSON.stringify(args).slice(0, 60)}`);
  }
  assert.deepEqual(fake.calls, []);
  const refused = await call("taiga_tasks_create", { project: 49, subject: "A", description: cardText().replace("**Context**", "**Context**\n\n**Context**") });
  assert.match(text(refused), /twice: Context/);
  assert.deepEqual(writes(fake), []);

  const ok = await call("taiga_tasks_create", { project: 49, subject: "A", description: none });
  assert.notEqual(ok.isError, true);
  assert.deepEqual(writes(fake).filter(([, path]) => path === "/tasks").length, 1);
  await call("taiga_userstories_create", { project: 49, subject: "S", description: cardText("Why.", STORY) });
  assert.equal(writes(fake).filter(([, path]) => path === "/userstories").length, 1);
  await client.close();
});

test("an update that does not touch the description is not checked, and a valid new description is written", async () => {
  const fake = fakeClient();
  const client = await connected(fake);
  await client.callTool({ name: "taiga_tasks_update", arguments: { id: 5, version: 1, subject: "Renamed" } });
  await client.callTool({ name: "taiga_userstories_update", arguments: { id: 6, version: 1, subject: "Renamed" } });
  assert.deepEqual(writes(fake).map(([m, p, b]) => [m, p, Object.keys(b)]), [["PATCH", "/tasks/5", ["subject", "version"]], ["PATCH", "/userstories/6", ["subject", "version"]]]);
  await client.callTool({ name: "taiga_userstories_update", arguments: { id: 6, version: 1, description: cardText("Why.", STORY) } });
  assert.equal(writes(fake).length, 3);
  await client.close();
});

test("bulk creation of Tasks and Stories is refused with no write and points to the single create", async () => {
  const fake = fakeClient();
  const client = await connected(fake);
  const tasks = await client.callTool({ name: "taiga_tasks_bulk_create", arguments: { project_id: 49, bulk_tasks: "A\nB" } });
  const stories = await client.callTool({ name: "taiga_userstories_bulk_create", arguments: { project_id: 49, bulk_stories: "A\nB" } });
  assert.deepEqual([tasks.isError, stories.isError], [true, true]);
  assert.match(tasks.content[0].text, /taiga_tasks_create/);
  assert.match(stories.content[0].text, /taiga_userstories_create/);
  assert.deepEqual(fake.calls, []);
  await client.close();
});

test("the tool descriptions name the contract of each kind", async () => {
  const client = await connected(fakeClient());
  const { tools } = await client.listTools();
  const field = (name) => JSON.stringify(tools.find((t) => t.name === name).inputSchema.properties.description);
  assert.match(field("taiga_tasks_create"), /Purpose.*TDD Strategy.*Execution Notes/);
  assert.match(field("taiga_userstories_update"), /Goal.*Acceptance Criteria/);
  await client.close();
});

test("the built shared module carries the description contracts and the bootstrap seeds, with no source file read", async () => {
  const shared = await import("../../shared/dist/index.js");
  const files = await import("../../shared/dist/templates.gen.js");
  assert.deepEqual(shared.descriptionContract("task"), TASK);
  assert.deepEqual(shared.descriptionContract("story"), STORY);
  for (const name of ["library.json", "default-project-v1.0.0.json", "default-workflow-v1.0.0.json"]) assert.ok(name in files.TEMPLATE_FILES, name);
  assert.equal(shared.descriptionProblem("task", cardText()), null);
});

test("#200: the description argument announces only the rules a heading really has", () => {
  const told = (fieldRules: Record<string, { requirement: "required" | "optional"; instructions: string }>) => descriptionField("D.", { sections: ["constructor", "toString"], fieldRules }).description!;
  assert.match(told({}), /: constructor, toString\./);
  assert.doesNotMatch(told({}), /undefined/);
  assert.match(told({ constructor: { requirement: "required", instructions: "c" }, toString: { requirement: "optional", instructions: "t" } } as never), /constructor \(required, not None\), toString \(optional, may be left out\)/);
});
