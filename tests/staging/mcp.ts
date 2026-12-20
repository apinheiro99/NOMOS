// Not a Playwright test on purpose: a failed one leaves a trace as an artifact, and here tokens travel.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test, { after } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

/** The sections of a Task description, each with a line of text: a Task cannot be created without them. */
const TASK_DESCRIPTION = ["Execution Type", "Purpose", "Context", "What to do", "Deliverables", "Acceptance / Evidence", "TDD Strategy", "Do not", "Dependencies", "Documentation", "Execution Notes"].map((name) => `**${name}**\n${name === "Execution Type" ? "Implementation" : "E2E."}`).join("\n\n");

const base = process.env.NOMOS_STAGING_URL!, number = process.env.NOMOS_E2E_PROJECT!;
type Actor = { id: string; name: string; kind: string; account: string | null; permissions: string[] };
type Directory = { revision: number; actors: Actor[]; defaults: Record<string, string | null>; executionDefaults: Record<string, string | null> };
type Version = { number: number; name: string | null; status: string; revision: number; document: { settings: { maxActiveTasks: number | null }; states: { name: string; connectorStatus: string | null }[] } };
type Task = { id: number; ref: number; version: number; status: number };
const clients: Client[] = [], created: { id: string }[] = [];

async function api<T>(method: string, path: string, body?: unknown, revision?: number): Promise<T> {
  const res = await fetch(`${base}/api/v1${path}`, {
    method, body: body === undefined ? undefined : JSON.stringify(body),
    headers: { "content-type": "application/json", origin: new URL(base).origin, ...(revision === undefined ? {} : { "if-match": `"${revision}"` }) },
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${(JSON.parse(text) as { code?: string }).code}`);
  return JSON.parse(text);
}

async function connect(token: string) {
  const client = new Client({ name: "staging", version: "1" });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { requestInit: { headers: { authorization: `Bearer ${token}` } } }));
  clients.push(client);
  return async <T>(name: string, args: Record<string, unknown> = {}): Promise<T & { isError?: boolean }> => {
    const res = await client.callTool({ name, arguments: args }, undefined, { timeout: 120_000 });
    const text = (res.content as { text: string }[])[0].text;
    // A refusal of a Taiga tool is plain text; one of NOMOS is JSON.
    const parsed = (() => { try { return JSON.parse(text); } catch { return { message: text }; } })();
    return res.isError ? { ...parsed, isError: true } : parsed;
  };
}
type Call = Awaited<ReturnType<typeof connect>>;
const ok = async <T>(call: Call, name: string, args: Record<string, unknown>) => {
  const answer = await call<T>(name, args);
  assert.ok(!answer.isError, `${name} failed: ${JSON.stringify(answer)}`);
  return answer;
};
const refused = async (call: Call, name: string, args: Record<string, unknown>, code: string) => assert.equal((await call<{ code: string }>(name, args)).code, code, name);

/** Only the assignee moves a card, and who creates its type is the first one: the account of each actor named here, and who creates a Task. */
async function cardsGoTo(call: Call, project_id: string, accounts: Record<string, string>, task: string | null, executionDefaults?: Record<string, string>) {
  const dir = await ok<Directory>(call, "nomos_list_actors", { project_id });
  await ok(call, "nomos_save_actors", { project_id, revision: dir.revision, actors: dir.actors.map((a) => ({ ...a, account: accounts[a.id] ?? a.account })), defaults: { ...dir.defaults, task }, executionDefaults: { ...dir.executionDefaults, ...executionDefaults } });
}

/** The two agents of the template, each with a fresh token. */
async function agents() {
  const calls: Record<string, Call> = {};
  for (const name of ["Claude", "GPT"]) {
    for (const old of (await api<{ id: string; name: string }[]>("GET", "/agents")).filter((a) => a.name === name)) await api("DELETE", `/agents/${old.id}`);
    const { id, token } = await api<{ id: string; token: string }>("POST", "/agents", { name });
    created.push({ id });
    calls[name] = await connect(token);
  }
  return calls;
}

after(async () => {
  for (const { id } of created) await api("DELETE", `/agents/${id}`).catch(() => undefined);
  await Promise.all(clients.map((c) => c.close()));
});

test("an administrator agent changes a workflow and the actors and moves a Task, and an agent without the permission is refused", async (t) => {
  const { revision, template } = await api<{ revision: number; template: { actors: Actor[] } }>("GET", "/template");
  const claude = template.actors.find((a) => a.id === "claude")!;
  if (!claude.permissions.includes("administrator")) await api("PUT", "/template", { ...template, actors: template.actors.map((a) => (a === claude ? { ...a, permissions: [...a.permissions, "administrator"] } : a)) }, revision);
  const calls = await agents();
  const [claudeCall, gpt] = [calls.Claude, calls.GPT];
  let project = { id: "", connectorProject: "" }, taiga = 0, task: Task, inProgress = 0, todo = 0;

  await t.test("Claude creates a project from the template and activates version 1", async () => {
    project = await ok(claudeCall, "nomos_create_project", { name: `E2E ${number} agent`, start: "template", idempotency_key: `e2e-${number}-agent` });
    const draft = await ok<Version>(claudeCall, "nomos_get_workflow", { project_id: project.id });
    await ok(claudeCall, "nomos_activate_workflow", { project_id: project.id, version: 1, revision: draft.revision, idempotency_key: `e2e-${number}-v1` });
  });

  await t.test("Claude changes the workflow in force: a new draft with another limit is activated as version 2", async () => {
    const draft = await ok<Version>(claudeCall, "nomos_create_draft", { project_id: project.id });
    const { document } = draft, max = document.settings.maxActiveTasks === 2 ? 3 : 2;
    const saved = await ok<Version>(claudeCall, "nomos_save_draft", { project_id: project.id, version: draft.number, revision: draft.revision, document: { ...document, settings: { ...document.settings, maxActiveTasks: max } } });
    await ok(claudeCall, "nomos_activate_workflow", { project_id: project.id, version: saved.number, revision: saved.revision, idempotency_key: `e2e-${number}-v2` });
    const now = await ok<Version>(claudeCall, "nomos_get_workflow", { project_id: project.id, version: 2 });
    assert.deepEqual([now.number, now.status, now.document.settings.maxActiveTasks], [2, "active", max]);
    inProgress = Number(now.document.states.find((s) => s.name === "In Progress")!.connectorStatus);
    todo = Number(now.document.states.find((s) => s.name === "To Do")!.connectorStatus);
  });

  await t.test("Claude names the version in force and deletes a draft, whose number never comes back; GPT may not", async () => {
    const before = await ok<Version>(claudeCall, "nomos_get_workflow", { project_id: project.id, version: 2 });
    const named = await ok<Version>(claudeCall, "nomos_rename_workflow", { project_id: project.id, version: 2, name: "Delivery" });
    assert.deepEqual(named, { ...before, name: "Delivery" });
    const draft = await ok<Version>(claudeCall, "nomos_create_draft", { project_id: project.id });
    assert.deepEqual([draft.number, draft.name], [3, "Delivery"]);
    await refused(gpt, "nomos_rename_workflow", { project_id: project.id, version: 2, name: "Mine" }, "permission-denied");
    await refused(gpt, "nomos_delete_draft", { project_id: project.id, version: 3 }, "permission-denied");
    await ok(claudeCall, "nomos_delete_draft", { project_id: project.id, version: 3 });
    await refused(claudeCall, "nomos_delete_draft", { project_id: project.id, version: 2 }, "version-used");
    assert.equal((await ok<Version>(claudeCall, "nomos_create_draft", { project_id: project.id })).number, 4);
  });

  await t.test("Claude saves the actors with one more person and reads them back", async () => {
    const dir = await ok<Directory>(claudeCall, "nomos_list_actors", { project_id: project.id });
    const actors = [...dir.actors, { id: "e2e", name: "E2E reviewer", kind: "person", account: "e2e", permissions: ["read"] }];
    await ok(claudeCall, "nomos_save_actors", { project_id: project.id, revision: dir.revision, actors, defaults: dir.defaults, executionDefaults: dir.executionDefaults });
    const back = await ok<Directory>(claudeCall, "nomos_list_actors", { project_id: project.id });
    assert.deepEqual([back.revision, back.actors.map((a) => a.name)], [dir.revision + 1, actors.map((a) => a.name)]);
  });

  await t.test("GPT, without the administrator permission, is refused and the actors do not change", async () => {
    const before = await ok<Directory>(gpt, "nomos_list_actors", { project_id: project.id });
    await refused(gpt, "nomos_activate_workflow", { project_id: project.id, version: 2, revision: 1, idempotency_key: `e2e-${number}-gpt` }, "permission-denied");
    await refused(gpt, "nomos_save_actors", { project_id: project.id, revision: before.revision, actors: before.actors, defaults: before.defaults, executionDefaults: before.executionDefaults }, "permission-denied");
    assert.equal((await ok<Directory>(gpt, "nomos_list_actors", { project_id: project.id })).revision, before.revision);
  });

  await t.test("Claude joins the Taiga project and its own login is saved, a wrong one is refused", async () => {
    const full = await ok<{ connectorProject: string }>(claudeCall, "nomos_get_project", { project_id: project.id });
    taiga = Number(full.connectorProject);
    // The account must belong to the project, as any Taiga user does. It is added with the account of the Connector, before Claude has a login.
    const roles = await ok<{ id: number; slug: string }[]>(claudeCall, "taiga_roles_list", { project: taiga });
    await ok(claudeCall, "taiga_memberships_create", { project: taiga, role: (roles.find((r) => r.slug === "product-owner") ?? roles[0]).id, username: "claude" });
    const agent = (await api<{ id: string; name: string }[]>("GET", "/agents")).find((a) => a.name === "Claude")!;
    await assert.rejects(api("PUT", `/agents/${agent.id}/login`, { username: "claude", password: "incorrect" }), /422 agent-login-refused/);
    assert.equal((await api<{ account: string | null }[]>("GET", "/agents")).find((a) => a.name === "Claude")!.account, null);
    assert.equal((await api<{ account: string }>("PUT", `/agents/${agent.id}/login`, { username: "claude", password: "disposable" })).account, "claude");
    // Claude creates and so holds its new Tasks; who implements them is GPT, so the start of one changes hands.
    await cardsGoTo(claudeCall, project.id, { claude: "claude" }, "claude", { Implementation: "gpt" });
  });

  await t.test("Claude creates a Task in Taiga and moves it to In Progress, and Taiga records the move in the name of Claude", async () => {
    const me = await ok<{ id: number }>(claudeCall, "taiga_users_me", {});
    task = await ok<Task>(claudeCall, "taiga_tasks_create", { project: taiga, subject: `E2E ${number} task`, description: TASK_DESCRIPTION });
    assert.equal((await ok<Task & { assigned_to: number }>(claudeCall, "taiga_tasks_get", { id: task.id })).assigned_to, me.id);
    const move = (key: string, artifact?: unknown) => ok<{ decision: string }>(claudeCall, "nomos_execute_transition", { project_id: project.id, item: task.ref, to: "In Progress", idempotency_key: `e2e-${number}-${key}`, artifact });
    // To Do → In Progress asks for an Implementation Blueprint.
    assert.equal((await move("no-artifact")).decision, "DENY");
    assert.equal((await ok<Task>(claudeCall, "taiga_tasks_get", { id: task.id })).status, todo);
    const shown = await ok<{ transitions: { to: string; artifact?: { name: string; sections: string[] } }[] }>(claudeCall, "nomos_get_transitions", { project_id: project.id, item: task.ref, actor: "Claude" });
    const asked = shown.transitions.find((x) => x.to === "In Progress")!.artifact!;
    assert.equal(asked.name, "Implementation Blueprint");
    const allowed = await move("move", { model: "claude-staging", effort: "High", sections: Object.fromEntries(asked.sections.map((name) => [name, `E2E ${name}`])) });
    assert.equal(allowed.decision, "ALLOW");
    assert.equal((await ok<Task>(claudeCall, "taiga_tasks_get", { id: task.id })).status, inProgress);
    // The Task was of Claude's own account. The receiver is GPT, whose account is the one of the Connector: one write changes both.
    const moved = await ok<Task & { assigned_to: number }>(claudeCall, "taiga_tasks_get", { id: task.id });
    assert.notEqual(moved.assigned_to, me.id);
    const history = await ok<{ comment?: string; user?: { username?: string }; values_diff?: Record<string, unknown> }[]>(claudeCall, "taiga_task_history", { id: task.id });
    const entry = history.find((h) => h.comment?.includes("Schema: Implementation Blueprint"));
    assert.equal(entry?.user?.username, "claude", "the history of the Task names the agent, not the account of the Connector");
    for (const field of ["status", "assigned_to"]) assert.ok(field in (entry?.values_diff ?? {}), `${field} is in the same history entry as the comment`);
    const comment = entry?.comment ?? "";
    for (const line of ["To Do → In Progress", "Schema: Implementation Blueprint", "Round: 1"]) assert.ok(comment.includes(line), line);
    assert.match(comment, /Schema: Implementation Blueprint \d+\.\d+\.\d+/, "history records a versioned Blueprint schema");
  });

  await t.test("descriptions follow their contracts in Taiga: valid ones persist as sent, broken ones leave Taiga unchanged, bulk is refused, and the workflow stays as it was", async () => {
    const STORY_DESCRIPTION = ["Goal", "Context", "Scope", "Acceptance Criteria", "Dependencies"].map((name) => `**${name}**\nE2E.`).join("\n\n");
    const rows = async (name: string) => {
      let page = 1, total = 0;
      const seen = new Set<number>();
      for (;;) {
        assert.ok(!seen.has(page), `${name}: repeated page ${page}`);
        seen.add(page);
        const answer = await ok<{ results?: unknown[]; has_more?: boolean; next_page?: number } | unknown[]>(claudeCall, name, { project: taiga, page });
        if (Array.isArray(answer)) return total + answer.length;
        total += (answer.results ?? []).length;
        if (!answer.has_more) return total;
        assert.ok(typeof answer.next_page === "number" && answer.next_page > page, `${name}: invalid next_page`);
        page = answer.next_page;
      }
    };
    const flow = () => ok<Version>(claudeCall, "nomos_get_workflow", { project_id: project.id, version: 2 });
    const [workflow, tasks, stories] = [await flow(), await rows("taiga_tasks_list"), await rows("taiga_userstories_list")];
    const own: { tool: string; id: number }[] = [];
    try {
      const story = await ok<{ id: number; description: string }>(claudeCall, "taiga_userstories_create", { project: taiga, subject: `E2E ${number} story`, description: STORY_DESCRIPTION });
      own.push({ tool: "taiga_userstories_delete", id: story.id });
      assert.equal((await ok<{ description: string }>(claudeCall, "taiga_userstories_get", { id: story.id })).description.trim(), STORY_DESCRIPTION);
      const valid = await ok<{ id: number }>(claudeCall, "taiga_tasks_create", { project: taiga, subject: `E2E ${number} described`, description: TASK_DESCRIPTION });
      own.push({ tool: "taiga_tasks_delete", id: valid.id });
      const stored = await ok<{ description: string; version: number }>(claudeCall, "taiga_tasks_get", { id: valid.id });
      assert.equal(stored.description.trim(), TASK_DESCRIPTION);

      // Broken: a missing section, a missing description, a Story shape on a Task. Nothing may reach Taiga.
      const broken = TASK_DESCRIPTION.replace("**Context**\nE2E.\n\n", "");
      for (const description of [broken, "", STORY_DESCRIPTION]) assert.equal((await claudeCall("taiga_tasks_create", { project: taiga, subject: `E2E ${number} broken`, description })).isError, true);
      assert.equal((await claudeCall("taiga_tasks_create", { project: taiga, subject: `E2E ${number} none` })).isError, true);
      assert.equal((await claudeCall("taiga_userstories_create", { project: taiga, subject: `E2E ${number} broken`, description: TASK_DESCRIPTION })).isError, true);
      assert.equal((await claudeCall("taiga_tasks_update", { id: valid.id, version: stored.version, description: broken })).isError, true);
      assert.equal((await ok<{ description: string }>(claudeCall, "taiga_tasks_get", { id: valid.id })).description.trim(), TASK_DESCRIPTION);
      assert.equal(await rows("taiga_tasks_list"), tasks + 1);
      assert.equal(await rows("taiga_userstories_list"), stories + 1);

      // An update that does not send the description leaves it as it was.
      await ok(claudeCall, "taiga_tasks_update", { id: valid.id, version: stored.version, subject: `E2E ${number} renamed` });
      assert.equal((await ok<{ description: string }>(claudeCall, "taiga_tasks_get", { id: valid.id })).description.trim(), TASK_DESCRIPTION);

      // Bulk creation cannot carry a description: refused, and nothing is created.
      assert.equal((await claudeCall("taiga_tasks_bulk_create", { project_id: taiga, bulk_tasks: "A\nB" })).isError, true);
      assert.equal((await claudeCall("taiga_userstories_bulk_create", { project_id: taiga, bulk_stories: "A\nB" })).isError, true);
      assert.equal(await rows("taiga_tasks_list"), tasks + 1);
      assert.equal(await rows("taiga_userstories_list"), stories + 1);
    } finally {
      for (const { tool, id } of own.reverse()) {
        const result = await claudeCall(tool, { id });
        assert.ok(!result.isError, `${tool} failed to clean up test-owned card ${id}: ${JSON.stringify(result)}`);
      }
    }
    assert.deepEqual(await flow(), workflow);
  });

  await t.test("each Execution Type starts its Task with the actor the project configured for it, a bad classification never reaches Taiga, and removing an actor leaves no default pointing at it", async () => {
    const TYPES = ["Implementation", "Investigation", "Documentation", "Operation"] as const;
    // No limit of active Tasks here: four Tasks start, and the limit is not what is being proved.
    const draft = await ok<Version>(claudeCall, "nomos_get_workflow", { project_id: project.id, version: 4 });
    const open = await ok<Version>(claudeCall, "nomos_save_draft", { project_id: project.id, version: 4, revision: draft.revision, document: { ...draft.document, settings: { ...draft.document.settings, maxActiveTasks: null } } });
    await ok(claudeCall, "nomos_activate_workflow", { project_id: project.id, version: 4, revision: open.revision, idempotency_key: `e2e-${number}-v4` });

    // The mapping is the opposite of the seed, so a route that read a name or a fixed actor would be caught.
    const dir = await ok<Directory>(claudeCall, "nomos_list_actors", { project_id: project.id });
    const [first, second] = [dir.actors.find((a) => a.id === "gpt")!, dir.actors.find((a) => a.id === "claude")!];
    const wanted: Record<string, Actor> = { Implementation: first, Investigation: second, Documentation: first, Operation: second };
    const executionDefaults = Object.fromEntries(TYPES.map((type) => [type, wanted[type].id]));
    await ok(claudeCall, "nomos_save_actors", { project_id: project.id, revision: dir.revision, actors: dir.actors, defaults: dir.defaults, executionDefaults });
    const saved = await ok<Directory>(claudeCall, "nomos_list_actors", { project_id: project.id });
    assert.deepEqual(saved.executionDefaults, executionDefaults);
    assert.deepEqual(saved.defaults, dir.defaults, "the defaults of Story and Issue did not change");

    for (const type of TYPES) {
      const card = await ok<Task>(claudeCall, "taiga_tasks_create", { project: taiga, subject: `E2E ${number} ${type}`, description: TASK_DESCRIPTION.replace("**Execution Type**\nImplementation", `**Execution Type**\n${type}`) });
      const asked = (await ok<{ transitions: { to: string; artifact?: { sections: string[] } }[] }>(claudeCall, "nomos_get_transitions", { project_id: project.id, item: card.ref, actor: "Claude" })).transitions.find((x) => x.to === "In Progress")!.artifact!;
      const moved = await ok<{ decision: string; steps: { name: string; detail: string }[] }>(claudeCall, "nomos_execute_transition", { project_id: project.id, item: card.ref, to: "In Progress", idempotency_key: `e2e-${number}-type-${type}`, artifact: { model: "claude-staging", effort: "High", sections: Object.fromEntries(asked.sections.map((name) => [name, `E2E ${name}`])) } });
      assert.equal(moved.decision, "ALLOW", type);
      assert.equal(moved.steps.find((s) => s.name === "Assign Actor")?.detail, `Assigned to ${wanted[type].name}.`, type);
    }

    // A classification that is missing, outside the four, or twice never creates the Task.
    const before = (await ok<unknown[] | { results: unknown[] }>(claudeCall, "taiga_tasks_list", { project: taiga }));
    for (const description of [
      TASK_DESCRIPTION.replace("**Execution Type**\nImplementation\n\n", ""),
      TASK_DESCRIPTION.replace("Implementation", "Validation"),
      TASK_DESCRIPTION.replace("Implementation", "Implementation or Operation"),
      `${TASK_DESCRIPTION}\n\n**Execution Type**\nOperation`,
    ]) assert.equal((await claudeCall("taiga_tasks_create", { project: taiga, subject: `E2E ${number} bad type`, description })).isError, true);
    assert.deepEqual(await ok<unknown[] | { results: unknown[] }>(claudeCall, "taiga_tasks_list", { project: taiga }), before);

    // An actor that an Execution Type still points at cannot be removed; once the mapping is cleared it can.
    const now = await ok<Directory>(claudeCall, "nomos_list_actors", { project_id: project.id });
    const target = now.actors.find((a) => a.id === "e2e")!;
    await ok(claudeCall, "nomos_save_actors", { project_id: project.id, revision: now.revision, actors: now.actors, defaults: now.defaults, executionDefaults: { ...now.executionDefaults, Operation: target.id } });
    const pointed = await ok<Directory>(claudeCall, "nomos_list_actors", { project_id: project.id });
    const without = pointed.actors.filter((a) => a.id !== target.id);
    await refused(claudeCall, "nomos_save_actors", { project_id: project.id, revision: pointed.revision, actors: without, defaults: pointed.defaults, executionDefaults: pointed.executionDefaults }, "invalid-actor-directory");
    await ok(claudeCall, "nomos_save_actors", { project_id: project.id, revision: pointed.revision, actors: without, defaults: pointed.defaults, executionDefaults: { ...pointed.executionDefaults, Operation: null } });
    const cleaned = await ok<Directory>(claudeCall, "nomos_list_actors", { project_id: project.id });
    assert.ok(!cleaned.actors.some((a) => a.id === target.id) && !Object.values(cleaned.executionDefaults).includes(target.id));
  });

  await t.test("a move the workflow does not have is denied, and the status cannot be changed around it", async () => {
    const move = await ok<{ decision: string }>(claudeCall, "nomos_execute_transition", { project_id: project.id, item: task.ref, to: "Done", idempotency_key: `e2e-${number}-skip` });
    assert.equal(move.decision, "DENY");
    const current = await ok<Task>(claudeCall, "taiga_tasks_get", { id: task.id });
    await refused(claudeCall, "taiga_tasks_update", { id: task.id, version: current.version, status: current.status + 1 }, "governed-property");
    assert.equal((await ok<Task>(claudeCall, "taiga_tasks_get", { id: task.id })).status, inProgress);
  });
});

type Scenario = {
  cards: Record<string, { owned: boolean }>;
  steps: { card: string; actor: string; to: string; expect: "ALLOW" | "DENY"; artifact?: boolean; recipient?: string; assigned?: string; why?: string }[];
};

// The moves are data: tests/staging/scenarios. After each one, Taiga must show the new status, or the old one when refused.
test("the default workflow allows and refuses what the scenario file says", async () => {
  const scenario = JSON.parse(readFileSync(new URL("scenarios/default-flow.json", import.meta.url), "utf8")) as Scenario;
  const calls = await agents(), claude = calls.Claude;
  const project = await ok<{ id: string }>(claude, "nomos_create_project", { name: `E2E ${number} flow`, start: "template", idempotency_key: `e2e-${number}-flow` });
  const draft = await ok<Version>(claude, "nomos_get_workflow", { project_id: project.id });
  await ok(claude, "nomos_activate_workflow", { project_id: project.id, version: 1, revision: draft.revision, idempotency_key: `e2e-${number}-flow-v1` });
  const taiga = Number((await ok<{ connectorProject: string }>(claude, "nomos_get_project", { project_id: project.id })).connectorProject);
  const roles = await ok<{ id: number; slug: string }[]>(claude, "taiga_roles_list", { project: taiga });
  await ok(claude, "taiga_memberships_create", { project: taiga, role: (roles.find((r) => r.slug === "product-owner") ?? roles[0]).id, username: "claude" });
  const cards: Record<string, Task> = {};
  for (const [name, card] of Object.entries(scenario.cards)) {
    await cardsGoTo(claude, project.id, { claude: "claude" }, card.owned ? "claude" : null);
    cards[name] = await ok<Task>(claude, "taiga_tasks_create", { project: taiga, subject: `E2E ${number} ${name}`, description: TASK_DESCRIPTION });
  }
  const statusOf = async (card: Task) => (await ok<Task>(claude, "taiga_tasks_get", { id: card.id })).status;

  for (const [index, step] of scenario.steps.entries()) {
    const label = `step ${index + 1}: ${step.actor} moves ${step.card} to ${step.to}${step.why ? ` (${step.why})` : ""}`;
    const call = calls[step.actor], card = cards[step.card];
    let artifact: unknown;
    if (step.artifact) {
      const shown = await ok<{ transitions: { to: string; artifact?: { sections: string[] } }[] }>(call, "nomos_get_transitions", { project_id: project.id, item: card.ref, actor: step.actor });
      const asked = shown.transitions.find((x) => x.to === step.to)?.artifact;
      assert.ok(asked, `${label}: no artifact is asked for`);
      artifact = { model: "e2e-staging", effort: "High", sections: Object.fromEntries(asked.sections.map((s) => [s, s === "Recipient actor" ? step.recipient : `E2E ${s}`])) };
    }
    const before = await statusOf(card);
    const answer = await call<{ decision: string; reason: string; steps: { detail: string }[] }>("nomos_execute_transition", { project_id: project.id, item: card.ref, to: step.to, idempotency_key: `e2e-${number}-flow-${index}`, artifact });
    assert.equal(answer.decision, step.expect, `${label}: ${JSON.stringify(answer)}`);
    assert.equal((await statusOf(card)) !== before, step.expect === "ALLOW", `${label}: status in Taiga`);
    if (step.assigned) assert.ok(answer.steps.some((s) => s.detail === `Assigned to ${step.assigned}.`), `${label}: ${JSON.stringify(answer.steps)}`);
  }
});
