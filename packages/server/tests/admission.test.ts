import assert from "node:assert/strict";
import test from "node:test";
import type pg from "pg";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createTaigaConnector } from "../dist/connectors/taiga/connector.js";
import { taigaProjectSource } from "../dist/connectors/taiga/projects.js";
import { migrate } from "../dist/db/migrate.js";
import { createNomosServer } from "../dist/server.js";
import { createUseCases } from "../dist/use-cases.js";
import { needsDatabase, withDatabase } from "./support/pg.ts";
import { memoryTaiga } from "./support/taiga.ts";

test("every tool is declared: the ones that write say what they change, the others are listed as reads", () => {
  const tools = new Map<string, string>();
  const connector = createTaigaConnector({} as never);
  connector.register({ tool: (...args: unknown[]) => { assert.equal(args.length, 4, String(args[0])); tools.set(String(args[0]), String(args[3])); } } as never);
  const writing = [...tools].filter(([, handler]) => /client\s*\.(post|put|patch|delete|postMultipart)\b|\bbulk\(/.test(handler)).map(([name]) => name);
  assert.ok(writing.length > 100);
  // These two write through a helper that the source of the handler does not show.
  assert.deepEqual(Object.keys(connector.mutates).sort(), [...writing, "taiga_uuid_initialize_project", "taiga_uuid_backfill"].sort());
  assert.deepEqual([...connector.reads].sort(), [...tools.keys()].filter((name) => !connector.mutates[name]).sort());
});

const SECTIONS = ["Execution Type", "Purpose", "Context", "What to do", "Deliverables", "Acceptance / Evidence", "TDD Strategy", "Do not", "Dependencies", "Documentation", "Execution Notes"];
const STORY = ["Goal", "Context", "Scope", "Acceptance Criteria", "Dependencies"].map((s) => `**${s}**\nText.`).join("\n\n");
const description = SECTIONS.map((s) => `**${s}**\n${s === "Execution Type" ? "Implementation" : "Text."}`).join("\n\n");

test("a direct call never changes the status that a workflow governs", needsDatabase, () => withDatabase(async (pool) => {
  await migrate(pool);
  const { tables, state, client: taiga } = memoryTaiga();
  const use = createUseCases(pool, taigaProjectSource(async () => taiga));
  const { id } = await use.projects.create({ name: "Shop", start: "template" }, "k", "test");
  const project = tables.projects[0].id;
  const status = (name: string) => tables["task-statuses"].find((s) => s.project === project && s.name === name)!.id;
  const task = { id: 1001, ref: 1, version: 1, project, subject: "One", status: status("To Do") };
  tables.tasks = [task, { ...task, id: 1002, project: 999 }];
  // The account every actor of the template has here is a member, so a new card can be given to it.
  tables.users = [{ id: 7, username: "owner", project }];
  tables.userstories = [{ id: 2001, ref: 9, version: 1, project, subject: "Story" }];
  tables.projects.push({ id: 999, name: "Free", default_task_status: 5 });

  const client = new Client({ name: "test", version: "1" });
  const [near, far] = InMemoryTransport.createLinkedPair();
  await Promise.all([createNomosServer([createTaigaConnector(taiga)], use).connect(far), client.connect(near)]);
  const call = async (name: string, args: Record<string, unknown>) => {
    const before = state.writes;
    const result = await client.callTool({ name, arguments: args });
    return { text: (result.content as { text: string }[])[0].text, wrote: state.writes > before, refused: !!result.isError };
  };
  const passes = async (name: string, args: Record<string, unknown>) => assert.deepEqual({ ...(await call(name, args)), text: "" }, { text: "", wrote: true, refused: false }, name);
  const denied = async (name: string, args: Record<string, unknown>, why: RegExp) => {
    const { text, wrote, refused } = await call(name, args);
    assert.deepEqual([JSON.parse(text).code, wrote, refused], ["governed-property", false, true], name);
    assert.match(JSON.parse(text).detail, why);
  };

  // Without an active workflow nothing is governed.
  await passes("taiga_tasks_update", { id: 1001, version: 1, status: status("Done") });
  await use.activations.activate(id, 1, 1, "a", "test");
  tables.tasks[0].status = status("To Do");

  await denied("taiga_tasks_update", { id: 1001, version: 1, subject: "Other", status: status("Done") }, /nomos_execute_transition/);
  assert.deepEqual([tables.tasks[0].subject, tables.tasks[0].status], ["One", status("To Do")]);
  await passes("taiga_tasks_update", { id: 1001, version: 1, subject: "Other" });
  await passes("taiga_tasks_update", { id: 1002, version: 1, status: 5 });

  await passes("taiga_tasks_create", { project, subject: "New", description, status: status("To Do") });
  await denied("taiga_tasks_create", { project, subject: "New", description, status: status("Done") }, /starts every Task in To Do/);
  tables.projects[0].default_task_status = status("Done");
  await denied("taiga_tasks_create", { project, subject: "New", description }, /starts every Task in To Do/);
  tables.projects[0].default_task_status = status("To Do");
  await passes("taiga_tasks_create", { project, subject: "New", description });
  const bulk = await call("taiga_tasks_bulk_create", { project_id: project, bulk_tasks: "A\nB" });
  assert.equal(bulk.wrote, false);
  assert.equal(bulk.refused, true);
  assert.match(bulk.text, /taiga_tasks_create/);
  await denied("taiga_task_statuses_delete", { id: status("Done") }, /governs the status/);

  // Owner, blocked and the Story are properties of the workflow too.
  for (const [fields, why] of [[{ assigned_to: 7 }, /who is assigned/], [{ is_blocked: true }, /are blocked/], [{ blocked_note: "why" }, /are blocked/], [{ user_story: 3 }, /the Story of/]] as const) await denied("taiga_tasks_update", { id: 1001, version: 1, ...fields }, why);
  await denied("taiga_userstories_update", { id: 2001, version: 1, is_blocked: true }, /Stories are blocked/);
  await passes("taiga_tasks_update", { id: 1002, version: 1, assigned_to: 7 });

  // A tool that nobody declared does not run; a read does.
  const other = createNomosServer([{ id: "other", mutates: {}, reads: new Set(["other_read"]), register: (server) => { for (const name of ["other_read", "other_write"]) server.tool(name, name, {}, async () => ({ content: [{ type: "text" as const, text: "ran" }] })); } }], use);
  const second = new Client({ name: "test", version: "1" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([other.connect(b), second.connect(a)]);
  const ran = async (name: string) => (await second.callTool({ name }) as { content: { text: string }[] }).content[0].text;
  assert.equal(await ran("other_read"), "ran");
  assert.equal(JSON.parse(await ran("other_write")).code, "undeclared-tool");
  await second.close();

  const events = (await use.audit.list(id, { result: "deny" })).items;
  assert.equal(events.length, 9);
  assert.deepEqual([events.at(-1)!.actor, events.at(-1)!.summary, events.at(-1)!.workflowVersion], ["MCP", "Direct call refused: taiga_tasks_update", 1]);
  await client.close();
}));

/** A governed project where each actor has its own account: Task #1 and Story #9 held by GPT, Task #2 by nobody, and a project NOMOS does not know. */
async function held(pool: pg.Pool) {
  await migrate(pool);
  const { tables, state, client: taiga } = memoryTaiga();
  const use = createUseCases(pool, taigaProjectSource(async () => taiga));
  const { id } = await use.projects.create({ name: "Shop", start: "template" }, "k", "test");
  await use.activations.activate(id, 1, 1, "a", "test");
  const now = await use.actors.get(id);
  await use.actors.save(id, { ...now, actors: now.actors.map((a) => ({ ...a, account: a.id })) }, now.revision, "test");
  const project = tables.projects[0].id;
  tables.users = ["owner", "claude", "gpt"].map((username, i) => ({ id: 7 + i, username, project }));
  tables.projects.push({ id: 999, name: "Free", default_task_status: 5 });
  const gpt = { username: "gpt" };
  const item = { version: 1, project, subject: "One", status: tables["task-statuses"].find((s) => s.project === project && s.name === "To Do")!.id };
  tables.tasks = [{ ...item, id: 1001, assigned_to_extra_info: gpt }, { ...item, id: 1002, assigned_to_extra_info: null }, { ...item, id: 1003, project: 999, assigned_to_extra_info: null }];
  tables.userstories = [{ ...item, id: 2001, assigned_to_extra_info: gpt }];
  tables.issues = [{ ...item, id: 3001, assigned_to_extra_info: null }];
  tables.epics = [{ ...item, id: 4001, assigned_to_extra_info: null }];
  tables.wiki = [{ ...item, id: 5001 }];
  /** Calls a tool as the holder of that token; nobody is the shared token. */
  const as = async (caller: string | undefined, name: string, args: Record<string, unknown>) => {
    const client = new Client({ name: "test", version: "1" });
    const [near, far] = InMemoryTransport.createLinkedPair();
    await Promise.all([createNomosServer([createTaigaConnector(taiga)], use, caller).connect(far), client.connect(near)]);
    const before = state.writes;
    const result = await client.callTool({ name, arguments: args });
    await client.close();
    return { text: (result.content as { text: string }[])[0].text, wrote: state.writes > before, refused: !!result.isError };
  };
  const passes = async (caller: string | undefined, name: string, args: Record<string, unknown>) => {
    const got = await as(caller, name, args);
    assert.deepEqual({ ...got, text: got.refused ? got.text : "" }, { text: "", wrote: true, refused: false }, `${caller} ${name}`);
    return got.text;
  };
  const denied = async (caller: string | undefined, name: string, args: Record<string, unknown>, code: string, why: RegExp) => {
    const { text, wrote, refused } = await as(caller, name, args);
    assert.deepEqual([refused, wrote], [true, false], `${caller} ${name}: ${text}`);
    assert.deepEqual(JSON.parse(text).code, code, `${caller} ${name}: ${text}`);
    assert.match(JSON.parse(text).detail, why, `${caller} ${name}`);
  };
  return { id, use, tables, state, project, passes, denied };
}

test("only the assignee comments on a Task or a Story through MCP, and deletes a comment there", needsDatabase, () => withDatabase(async (pool) => {
  const { id, use, passes, denied } = await held(pool);
  for (const [kind, item] of [["task", 1001], ["userstory", 2001]] as const) {
    for (const [tool, args] of [[`taiga_${kind}_comment_create`, { id: item, comment: "hello" }], [`taiga_${kind}_comment_delete`, { id: item, comment_id: "c1" }]] as const) {
      await denied("Claude", tool, args, "not-the-assignee", /Only GPT comments on it/);
      await denied(undefined, tool, args, "not-the-assignee", /own token/);
      await passes("GPT", tool, args);
    }
  }
  await denied("GPT", "taiga_task_comment_create", { id: 1002, comment: "hello" }, "not-the-assignee", /no assignee/);
  // Outside the workflow nothing changes: another project, issues and wiki.
  for (const [tool, item] of [["taiga_task_comment_create", 1003], ["taiga_issue_comment_create", 3001], ["taiga_wiki_comment_create", 5001]] as const) await passes(undefined, tool, { id: item, comment: "hello" });
  const [last] = (await use.audit.list(id, { result: "deny" })).items;
  assert.deepEqual([last.actor, last.summary], ["GPT", "Direct call refused: taiga_task_comment_create"]);
}));

test("through MCP nobody changes an assignee in a governed project, whatever the workflow asks", needsDatabase, () => withDatabase(async (pool) => {
  const { id, use, denied, passes } = await held(pool);
  // A workflow with no rule that reads or writes the assignee.
  const first = await use.workflows.get(id);
  const bare = { ...first.document, transitions: first.document.transitions.map((t) => ({ ...t, guards: [], effects: [] })) };
  const draft = await use.workflows.createDraft(id, bare, 1, "test");
  await use.activations.activate(id, draft.number, draft.revision, "bare", "test");
  for (const caller of ["GPT", undefined]) {
    for (const [tool, item, fields] of [["taiga_tasks_update", 1001, { assigned_to: 8 }], ["taiga_userstories_update", 2001, { assigned_to: 8 }], ["taiga_userstories_update", 2001, { assigned_users: [8] }], ["taiga_issues_update", 3001, { assigned_to: 8 }], ["taiga_epics_update", 4001, { assigned_to: 8 }]] as const) {
      await denied(caller, tool, { id: item, version: 1, ...fields }, "governed-property", /who is assigned/);
    }
  }
  await passes("GPT", "taiga_issues_update", { id: 3001, version: 1, subject: "Other" });
  await passes("GPT", "taiga_tasks_update", { id: 1003, version: 1, assigned_to: 8 });
}));

const CREATE = { story: "taiga_userstories_create", task: "taiga_tasks_create", issue: "taiga_issues_create", epic: "taiga_epics_create" } as const;

test("who creates each type of item is its first assignee, and the caller cannot choose it", needsDatabase, () => withDatabase(async (pool) => {
  const { id, use, tables, project, passes, denied } = await held(pool);
  assert.equal((await use.actors.get(id)).defaults.epic, "claude", "a new project has a creator for every type");
  const creators = async (defaults: Record<keyof typeof CREATE, string | null>) => {
    const now = await use.actors.get(id);
    // The Execution Type says who does a Task, not who holds it when it is born.
    await use.actors.save(id, { ...now, defaults, executionDefaults: { ...now.executionDefaults, Implementation: "claude" } }, now.revision, "test");
  };
  await creators({ story: "gpt", task: "gpt", issue: "claude", epic: "owner" });
  const born = (kind: keyof typeof CREATE, extra: object = {}) => ({ project, subject: `New ${kind}`, ...(kind === "task" || kind === "story" ? { description: kind === "task" ? description : STORY } : {}), ...extra });
  const assigneeOf = async (kind: keyof typeof CREATE, args: object) => (JSON.parse(await passes("Claude", CREATE[kind], args as Record<string, unknown>)) as { assigned_to?: number }).assigned_to;
  for (const [kind, user] of [["story", 9], ["task", 9], ["issue", 8], ["epic", 7]] as const) {
    assert.equal(await assigneeOf(kind, born(kind)), user, kind);
    await denied("Claude", CREATE[kind], born(kind, { assigned_to: user }), "governed-property", /who is assigned/);
  }
  await denied("Claude", CREATE.story, born("story", { assigned_users: [8] }), "governed-property", /who is assigned/);
  // Creating many at once cannot name an assignee, so it would leave them without the one they are owed.
  const bulk = [["taiga_epics_bulk_create", { project_id: project, bulk_epics: "A" }], ["taiga_issues_bulk_create", { project_id: project, bulk_issues: "A" }], ["taiga_epics_related_userstories_bulk_create", { project_id: project, epic_id: 4001, bulk_userstories: "A" }]] as const;
  for (const [tool, args] of bulk) await denied("Claude", tool, args, "no-first-assignee", /one at a time/);

  // An account that is not a member cannot be given a card, and none is born without its assignee.
  const users = tables.users;
  tables.users = [];
  await denied("Claude", CREATE.task, born("task"), "no-first-assignee", /not a member/);
  tables.users = users;

  await creators({ story: null, task: null, issue: null, epic: null });
  for (const kind of ["story", "task", "issue", "epic"] as const) assert.equal(await assigneeOf(kind, born(kind)), undefined, kind);
  await denied("Claude", CREATE.task, born("task", { assigned_to: 8 }), "governed-property", /who is assigned/);
  for (const [tool, args] of bulk) await passes("Claude", tool, args);
  // A project NOMOS does not govern keeps what the caller sends.
  assert.equal(await assigneeOf("issue", { project: 999, subject: "Free", assigned_to: 8 }), 8);
}));
