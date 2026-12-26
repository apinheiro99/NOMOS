import assert from "node:assert/strict";
import test from "node:test";
import { ApiError, type NomosApi } from "../src/api/nomos-api.ts";
import { emptyWorkflow } from "@nomos/shared";

const rejectsWith = (status: number, work: () => Promise<unknown>) =>
  assert.rejects(work, (e) => e instanceof ApiError && e.problem.status === status && e.problem.detail.length > 0);

/** The behavior every NomosApi adapter must have. The HTTP adapter runs this same suite, so the mock cannot lie. */
export function apiContract(name: string, create: () => NomosApi | Promise<NomosApi>, options: { skip?: string | false } = {}) {
  const project = async (api: NomosApi, start: "import" | "blank") => {
    const [source] = await api.projects.available();
    return api.projects.create({ name: "Contract", connectorProject: source.id, start }, "key-1");
  };

  test(`${name}: creating a project is idempotent and imports the Connector statuses`, options, async () => {
    const api = await create();
    const before = (await api.projects.list()).length;
    const created = await project(api, "import");
    const [source] = await api.projects.available();
    assert.notEqual(source?.id, created.connectorProject);
    const again = await api.projects.create({ name: "Other", connectorProject: created.connectorProject, start: "blank" }, "key-1");
    assert.equal(again.id, created.id);
    assert.equal((await api.projects.list()).length, before + 1);
    const [draft] = await api.workflows.versions(created.id);
    assert.deepEqual(draft.document.states.map((s) => s.connectorStatus), (await api.projects.statuses(created.id)).map((s) => s.id));
  });

  test(`${name}: the wake texts are global, a variable that does not exist is refused, and no wake is logged until a client reports one`, options, async () => {
    const api = await create();
    const before = await api.notifications.settings();
    await rejectsWith(422, () => api.notifications.saveSettings({ text: "Hi {nobody}", assignedText: "ok", textWait: 1, assignedEvery: 1 }));
    assert.deepEqual(await api.notifications.settings(), before);
    const saved = await api.notifications.saveSettings({ text: "{card} moved from {from} to {to}", assignedText: "{card} waits", textWait: 0, assignedEvery: 5 });
    assert.deepEqual(await api.notifications.settings(), saved);
    assert.deepEqual(await api.notifications.wakes(), []);
    await rejectsWith(404, () => api.notifications.test("0192f1a0-0000-7000-8000-0000000000bb"));
    await api.notifications.saveSettings(before);
  });

  test(`${name}: a stale save loses with 412 and changes nothing`, options, async () => {
    const api = await create();
    const { id } = await project(api, "blank");
    const [draft] = await api.workflows.versions(id);
    const saved = await api.workflows.saveDraft(id, draft.number, { ...emptyWorkflow(), settings: { maxActiveTasks: 7, taskSelection: "LAST" } }, draft.revision);
    assert.notEqual(saved.revision, draft.revision);
    await rejectsWith(412, () => api.workflows.saveDraft(id, draft.number, emptyWorkflow(), draft.revision));
    assert.equal((await api.workflows.versions(id))[0].document.settings.maxActiveTasks, 7);
    const directory = await api.actors.get(id);
    await api.actors.save(id, directory);
    await rejectsWith(412, () => api.actors.save(id, directory));
  });

  test(`${name}: activation runs once, changes of the version in force are checked, and it refuses an invalid workflow`, options, async () => {
    const api = await create();
    const { id } = await project(api, "import");
    const [draft] = await api.workflows.versions(id);
    const plan = await api.activations.plan(id, draft.number);
    const active = await api.activations.activate(id, plan, "activate-1");
    assert.equal(active.status, "active");
    assert.deepEqual(await api.activations.activate(id, plan, "activate-1"), active);
    // The version in force changes in place, under the same checks as an activation.
    // A plain draft save never reaches it.
    await rejectsWith(409, () => api.workflows.saveDraft(id, active.number, active.document, active.revision));
    await rejectsWith(422, () => api.workflows.saveInForce(id, active.number, emptyWorkflow(), active.revision));
    const [first, ...rest] = active.document.states;
    await rejectsWith(422, () => api.workflows.saveInForce(id, active.number, { ...active.document, states: [{ ...first, name: "Elsewhere" }, ...rest] }, active.revision));
    const changed = await api.workflows.saveInForce(id, active.number, { ...active.document, settings: { ...active.document.settings, maxActiveTasks: 3 } }, active.revision);
    assert.deepEqual([changed.number, changed.status, changed.release, changed.revision], [active.number, "active", active.release, active.revision + 1]);
    await rejectsWith(412, () => api.workflows.saveInForce(id, active.number, active.document, active.revision));
    const draft2 = await api.workflows.createDraft(id, active.document, active.number);
    await rejectsWith(409, () => api.workflows.saveInForce(id, draft2.number, active.document, draft2.revision));
    const [event] = (await api.audit.list(id, { type: "configuration" })).items;
    assert.equal(event.summary, `Workflow ${active.release} edited in force: Settings`);
    const next = await api.workflows.createDraft(id, emptyWorkflow(), active.number);
    await rejectsWith(422, async () => api.activations.activate(id, await api.activations.plan(id, next.number), "activate-2"));
    assert.equal((await api.projects.list()).find((p) => p.id === id)?.activeVersion, active.number);
  });

  test(`${name}: any version has a name, the one in force is not deleted and a number never comes back`, options, async () => {
    const api = await create();
    const { id } = await project(api, "import");
    const [draft] = await api.workflows.versions(id);
    await rejectsWith(409, () => api.workflows.deleteVersion(id, draft.number));
    const active = await api.activations.activate(id, await api.activations.plan(id, draft.number), "activate-1");
    const named = await api.workflows.rename(id, active.number, " Delivery ");
    assert.deepEqual(named, { ...active, name: "Delivery" });
    const next = await api.workflows.createDraft(id, active.document, active.number);
    const last = await api.workflows.createDraft(id, next.document, next.number);
    assert.equal(last.name, "Delivery");
    await api.workflows.deleteVersion(id, next.number);
    assert.equal((await api.workflows.versions(id))[0].basedOn, null);
    await api.workflows.deleteVersion(id, last.number);
    assert.equal((await api.workflows.createDraft(id, active.document, null)).number, last.number + 1);
    await rejectsWith(409, () => api.workflows.deleteVersion(id, active.number));
    await rejectsWith(404, () => api.workflows.rename(id, next.number, "Gone"));
    assert.equal((await api.workflows.rename(id, active.number, " ")).name, null);
    const events = (await api.audit.list(id, { type: "configuration" })).items.map((e) => e.summary);
    assert.deepEqual(events.slice(0, 2), [`Workflow v${active.number} renamed`, `Workflow draft v${last.number} deleted`]);
  });

  test(`${name}: the audit pages through everything exactly once, newest first`, options, async () => {
    const api = await create();
    const { id } = await project(api, "blank");
    for (let i = 0; i < 4; i++) await api.actors.save(id, await api.actors.get(id));
    const seen: string[] = [];
    let cursor: string | undefined;
    do {
      const page = await api.audit.list(id, { limit: 2, cursor });
      seen.push(...page.items.map((e) => e.id));
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    assert.equal(seen.length, 5);
    assert.equal(new Set(seen).size, 5);
  });

  test(`${name}: the Connector login is tested before it is saved, and the password never comes back`, options, async () => {
    const api = await create();
    const login = { url: "https://taiga.example.com", username: "helper", password: "<your-password>" };
    const { connector } = await api.system.connect(login);
    assert.deepEqual([connector.status, connector.url, connector.username], ["ok", login.url, login.username]);
    await rejectsWith(422, () => api.system.connect({ ...login, username: "other", password: "wrong" }));
    const status = await api.system.status();
    assert.equal(status.connector.username, "helper");
    assert.ok(!JSON.stringify(status).includes(login.password));
  });

  test(`${name}: a notifier token is apart from the MCP token, shown once and revocable`, options, async () => {
    const api = await create();
    await api.system.connect({ url: "https://taiga.example.com", username: "helper", password: "<your-password>" });
    const { token, ...agent } = await api.agents.create("Claude", "<agent-password>");
    const notifier = await api.agents.createNotifier(agent.id);
    assert.equal(notifier.agentId, agent.id);
    assert.notEqual(notifier.token, token);
    assert.ok(!JSON.stringify(await api.agents.list()).includes(notifier.token));
    assert.notEqual((await api.agents.createNotifier(agent.id)).token, notifier.token);
    await api.agents.revokeNotifier(agent.id);
    assert.deepEqual(await api.agents.list(), [agent]);
    await rejectsWith(404, () => api.agents.createNotifier("00000000-0000-7000-8000-000000000000"));
  });

  test(`${name}: an agent made for a project joins it in the same step, or nothing is created`, options, async () => {
    const api = await create();
    await api.system.connect({ url: "https://taiga.example.com", username: "helper", password: "<your-password>" });
    const { id } = await project(api, "blank");
    const before = await api.actors.get(id);
    await rejectsWith(412, () => api.agents.create("Claude", "<agent-password>", { projectId: id, revision: before.revision + 5 }));
    assert.deepEqual(await api.agents.list(), []);
    assert.equal((await api.actors.get(id)).actors.length, before.actors.length);
    await api.agents.create("Claude", "<agent-password>", { projectId: id, revision: before.revision });
    const after = await api.actors.get(id);
    assert.equal(after.actors.length, before.actors.length + 1);
    assert.equal(after.revision, before.revision + 1);
    assert.equal((await api.agents.list()).length, 1);
  });

  test(`${name}: an agent leaves a project, and from the last one its token is revoked, or nothing changes`, options, async () => {
    const api = await create();
    await api.system.connect({ url: "https://taiga.example.com", username: "helper", password: "<your-password>" });
    const { id } = await project(api, "blank");
    const start = await api.actors.get(id);
    const omega = await api.agents.create("Omega", "<agent-password>", { projectId: id, revision: start.revision });
    const sigma = await api.agents.create("Sigma", "<agent-password>", { projectId: id, revision: start.revision + 1 });
    const joined = await api.actors.get(id);
    const actorOf = (account: string) => joined.actors.find((a) => a.account === account)!;
    await rejectsWith(412, () => api.agents.leave(omega.id, { projectId: id, actorId: actorOf("Omega").id, revision: joined.revision - 1 }));
    await rejectsWith(422, () => api.agents.leave(omega.id, { projectId: id, actorId: actorOf("Sigma").id, revision: joined.revision }));
    assert.equal((await api.agents.list()).length, 2);
    assert.equal((await api.actors.get(id)).actors.length, joined.actors.length);
    await rejectsWith(409, () => api.agents.leave(omega.id, { projectId: id, actorId: actorOf("Omega").id, revision: joined.revision }));
    assert.equal((await api.agents.list()).length, 2);
    await api.agents.leave(omega.id, { projectId: id, actorId: actorOf("Omega").id, revision: joined.revision, revoke: true });
    const after = await api.actors.get(id);
    assert.equal(after.revision, joined.revision + 1);
    assert.equal(after.actors.length, joined.actors.length - 1);
    assert.deepEqual((await api.agents.list()).map((a) => a.id), [sigma.id]);
  });

  test(`${name}: each agent has one token, shown once, and a revoked one is gone`, options, async () => {
    const api = await create();
    await api.system.connect({ url: "https://taiga.example.com", username: "helper", password: "<your-password>" });
    const { token, ...agent } = await api.agents.create("Claude", "<agent-password>");
    assert.ok(token.length > 20);
    assert.deepEqual(await api.agents.list(), [agent]);
    await rejectsWith(409, () => api.agents.create("claude", "<agent-password>"));
    await api.agents.revoke(agent.id);
    assert.deepEqual(await api.agents.list(), []);
    await rejectsWith(404, () => api.agents.revoke(agent.id));
    assert.notEqual((await api.agents.create("Claude", "<agent-password>")).token, token);
  });

  test(`${name}: an agent login is saved only when the Connector accepts it, and never comes back`, options, async () => {
    const api = await create();
    await api.system.connect({ url: "https://taiga.example.com", username: "helper", password: "<your-password>" });
    const agent = await api.agents.create("Claude", "<agent-password>");
    await rejectsWith(422, () => api.agents.setLogin(agent.id, { username: "claude", password: "wrong" }));
    assert.equal((await api.agents.list())[0].account, "Claude");
    const saved = await api.agents.setLogin(agent.id, { username: "claude", password: "<agent-password>" });
    assert.equal(saved.account, "claude");
    assert.ok(!JSON.stringify(await api.agents.list()).includes("<agent-password>"));
    assert.equal((await api.agents.removeLogin(agent.id)).account, null);
    await rejectsWith(404, () => api.agents.setLogin("00000000-0000-7000-8000-000000000000", { username: "claude", password: "x" }));
  });

  test(`${name}: the template is edited once per revision and a new project is born from it`, options, async () => {
    const api = await create();
    const stored = await api.template.get();
    const saved = await api.template.save({ ...stored, template: { ...stored.template, priorities: [{ id: "only", name: "Only", color: "#123456" }] } });
    assert.equal(saved.revision, stored.revision + 1);
    await rejectsWith(412, () => api.template.save(stored));
  });

  test(`${name}: the chosen version is what a new project is born from, and the ones before keep theirs`, options, async () => {
    const api = await create();
    const born = (key: string) => api.projects.create({ name: key, start: "template", connectorProject: "" }, key);
    const source = await born("key-source");
    assert.equal(await api.workflows.getDefault(), null);
    await rejectsWith(409, () => api.workflows.setDefault(source.id, 1));
    const [v1] = await api.workflows.versions(source.id);
    await api.activations.activate(source.id, { version: 1, revision: v1.revision }, "activate-1");
    const draft = await api.workflows.createDraft(source.id, { ...v1.document, states: v1.document.states.map((s) => (s.id === "to-do" ? { ...s, name: "Queue", connectorStatus: null } : s)) }, 1);
    assert.equal(draft.number, 2);
    assert.deepEqual(await api.workflows.setDefault(source.id, 1), { projectId: source.id, number: 1 });
    const created = await born("key-born");
    const [copy] = await api.workflows.versions(created.id);
    assert.deepEqual(copy.document.states.filter((s) => s.itemType === "task").map((s) => s.connectorStatus), (await api.projects.statuses(created.id)).map((s) => s.id));
    assert.equal(await api.workflows.clearDefault(), null);
  });

  test(`${name}: only an uncertain move can be settled, and an unknown event is a 404`, options, async () => {
    const api = await create();
    const { id } = await project(api, "blank");
    const [event] = (await api.audit.list(id, { type: "configuration" })).items;
    await rejectsWith(409, () => api.audit.resolve(id, event.id, "failed", "Checked in Taiga", "k1"));
    await rejectsWith(404, () => api.audit.resolve(id, "999999", "failed", "Checked in Taiga", "k2"));
  });

  test(`${name}: an unknown project is a 404 that explains itself`, options, async () => {
    await rejectsWith(404, async () => (await create()).workflows.versions("nope"));
  });
}
