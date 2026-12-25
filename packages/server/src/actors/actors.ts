import type pg from "pg";
import { ActorDirectory, cumulative, type Actor, type Permission } from "@nomos/shared";
import { recordEvent } from "../audit/audit.js";
import { inTransaction } from "../db/project-lock.js";
import { Problem, parseInput, pick, projectNotFound, revisionConflict } from "../problem.js";

/**
 * The actor an agent is in a project: the agent actor of its account (the name of its token), and only then the one with its name.
 */
export function actorOf(actors: readonly Actor[], name: string): Actor | undefined {
  const same = (value: string) => value.toLowerCase() === name.trim().toLowerCase();
  const held = actors.filter((a) => a.kind === "agent" && same(a.account));
  return held.length === 1 ? held[0] : actors.find((a) => same(a.name));
}

/** The one write of the directory: the revision must be the one the person read, and the change is audited. */
async function store(client: pg.PoolClient, projectId: string, revision: number, directory: Omit<ActorDirectory, "revision">, author: string): Promise<void> {
  const { rows } = await client.query("UPDATE actor_directories SET directory = $3, revision = revision + 1 WHERE project_id::text = $1 AND revision = $2 RETURNING project_id", [projectId, revision, JSON.stringify(directory)]);
  if (rows.length === 0) throw revisionConflict(((await client.query("SELECT revision FROM actor_directories WHERE project_id::text = $1", [projectId])).rows[0]?.revision) ?? revision);
  const active = await client.query("SELECT number FROM workflow_versions WHERE project_id = $1 AND status = 'active'", [rows[0].project_id]);
  await recordEvent(client, rows[0].project_id, { actor: author, type: "configuration", summary: "Actors changed", workflowVersion: active.rows[0]?.number ?? null, steps: [{ name: "Save", outcome: "done", detail: `${directory.actors.length} actors.` }] });
}

export const createActors = (pool: pg.Pool) => ({
  async get(projectId: string): Promise<ActorDirectory> {
    const { rows } = await pool.query("SELECT revision, directory FROM actor_directories WHERE project_id::text = $1", [projectId]);
    if (rows.length === 0) throw projectNotFound();
    return ActorDirectory.parse({ ...rows[0].directory, revision: rows[0].revision });
  },

  /**
   * The agent of the project with this name, with the permission the action needs. Never a person: people act in the UI.
   */
  async agent(projectId: string, name: string, permission?: Permission): Promise<Actor> {
    const { actors } = await this.get(projectId);
    const actor = actors.find((a) => a.id === name) ?? actorOf(actors, name) ?? pick(actors, name, "actor");
    if (actor.kind !== "agent") throw new Problem(403, "not-an-agent", "Only agents act through MCP", `${actor.name} is a person and acts in the NOMOS UI. Use the name of the agent you are.`);
    if (permission && !actor.permissions.includes(permission)) throw new Problem(403, "permission-denied", "Not allowed", `${actor.name} does not have the "${permission}" permission in this project. A person can give it on the Actors page.`);
    return actor;
  },

  /**
   * The agent with this name that administers at least one project: what a setting of the whole of NOMOS asks for, as it belongs to none.
   */
  async administrator(name: string): Promise<Actor> {
    const { rows } = await pool.query("SELECT directory, revision FROM actor_directories");
    const found = rows.map((r) => actorOf(ActorDirectory.parse({ ...r.directory, revision: r.revision }).actors, name)).find((a) => a?.kind === "agent" && a.permissions.includes("administrator"));
    if (!found) throw new Problem(403, "permission-denied", "Not allowed", `This setting belongs to the whole of NOMOS: only an agent with the "administrator" permission in some project changes it, and ${name} has it in none.`);
    return found;
  },

  /**
   * The person who acts through the NOMOS UI. There is no login: the admin channel (network address and same origin) is the proof,
   * so the directory must name exactly one person who can execute and administer. Never an actor chosen by the browser.
   */
  async human(projectId: string): Promise<Actor> {
    const people = (await this.get(projectId)).actors.filter((a) => a.kind === "person" && a.permissions.includes("execute") && a.permissions.includes("administrator"));
    if (people.length !== 1) throw new Problem(409, "ambiguous-human-identity", "Who is the person?", `${people.length === 0 ? "No" : `${people.length}`} person of this project can both execute and administer, and exactly one must: the UI has no login to choose between them. Fix it on the Actors page.`);
    return people[0];
  },

  async save(projectId: string, input: unknown, revision: number, author: string): Promise<ActorDirectory> {
    const sent = parseInput(ActorDirectory.omit({ revision: true }), input, "actor-directory");
    const directory = { ...sent, actors: sent.actors.map((a) => ({ ...a, permissions: cumulative(a.permissions) })) };
    const ids = new Set(directory.actors.map((a) => a.id));
    if (ids.size !== directory.actors.length) throw new Problem(422, "invalid-actor-directory", "The actors are not valid", "Two actors have the same id.");
    if ([...Object.values(directory.defaults), ...Object.values(directory.executionDefaults)].some((id) => id !== null && !ids.has(id))) throw new Problem(422, "invalid-actor-directory", "The actors are not valid", "A default actor is not in the list. Choose another default first.");
    await inTransaction(pool, (client) => store(client, projectId, revision, directory, author));
    return { ...directory, revision: revision + 1 };
  },

  /** A new actor joins the project inside the transaction of the caller, so that what it comes with (an agent and its token) is saved with it or not at all. The revision is the one the person read. */
  async join(client: pg.PoolClient, projectId: string, revision: number, actor: Omit<Actor, "id" | "permissions">, author: string): Promise<void> {
    const { rows } = await client.query("SELECT directory, revision FROM actor_directories WHERE project_id::text = $1 FOR UPDATE", [projectId]);
    if (rows.length === 0) throw projectNotFound();
    if (rows[0].revision !== revision) throw revisionConflict(rows[0].revision);
    const sent = ActorDirectory.omit({ revision: true }).parse(rows[0].directory);
    if (sent.actors.some((a) => a.account.toLowerCase() === actor.account.toLowerCase())) throw new Problem(422, "invalid-actor-directory", "The actors are not valid", `${actor.account} already takes part in this project.`);
    const id = (await client.query("SELECT uuidv7() AS id")).rows[0].id as string;
    await store(client, projectId, revision, { ...sent, actors: [...sent.actors, { ...actor, id, permissions: [] }] }, author);
  },

  /** An actor leaves the project inside the transaction of the caller (the same one that revokes what it came with). `check` sees the actor before it goes and may refuse. */
  async leave(client: pg.PoolClient, projectId: string, revision: number, actorId: string, author: string, check?: (actor: Actor) => void): Promise<void> {
    const { rows } = await client.query("SELECT directory, revision FROM actor_directories WHERE project_id::text = $1 FOR UPDATE", [projectId]);
    if (rows.length === 0) throw projectNotFound();
    if (rows[0].revision !== revision) throw revisionConflict(rows[0].revision);
    const sent = ActorDirectory.omit({ revision: true }).parse(rows[0].directory);
    const actor = sent.actors.find((a) => a.id === actorId);
    if (!actor) throw new Problem(404, "actor-not-found", "Actor not found", "This actor is not in the project any more.");
    check?.(actor);
    const without = <T extends string | null>(value: T) => (value === actorId ? null : value);
    const entries = (record: Record<string, string | null>) => Object.fromEntries(Object.entries(record).map(([key, value]) => [key, without(value)]));
    await store(client, projectId, revision, {
      ...sent, actors: sent.actors.filter((a) => a.id !== actorId),
      defaults: entries(sent.defaults) as typeof sent.defaults, executionDefaults: entries(sent.executionDefaults) as typeof sent.executionDefaults,
    }, author);
  },
});
