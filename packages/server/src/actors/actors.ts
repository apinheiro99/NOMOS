import type pg from "pg";
import { ActorDirectory, type Actor, type Permission } from "@nomos/shared";
import { recordEvent } from "../audit/audit.js";
import { withTransaction } from "../db/project-lock.js";
import { Problem, parseInput, pick, projectNotFound, revisionConflict } from "../problem.js";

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
    const actor = pick((await this.get(projectId)).actors, name, "actor");
    if (actor.kind !== "agent") throw new Problem(403, "not-an-agent", "Only agents act through MCP", `${actor.name} is a person and acts in the NOMOS UI. Use the name of the agent you are.`);
    if (permission && !actor.permissions.includes(permission)) throw new Problem(403, "permission-denied", "Not allowed", `${actor.name} does not have the "${permission}" permission in this project. A person can give it on the Actors page.`);
    return actor;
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
    const directory = parseInput(ActorDirectory.omit({ revision: true }), input, "actor-directory");
    const ids = new Set(directory.actors.map((a) => a.id));
    if (ids.size !== directory.actors.length) throw new Problem(422, "invalid-actor-directory", "The actors are not valid", "Two actors have the same id.");
    if ([...Object.values(directory.defaults), ...Object.values(directory.executionDefaults)].some((id) => id !== null && !ids.has(id))) throw new Problem(422, "invalid-actor-directory", "The actors are not valid", "A default actor is not in the list. Choose another default first.");
    const client = await pool.connect();
    try {
      await withTransaction(client, async () => {
        const { rows } = await client.query("UPDATE actor_directories SET directory = $3, revision = revision + 1 WHERE project_id::text = $1 AND revision = $2 RETURNING project_id", [projectId, revision, JSON.stringify(directory)]);
        if (rows.length === 0) throw revisionConflict((await this.get(projectId)).revision);
        const active = await client.query("SELECT number FROM workflow_versions WHERE project_id = $1 AND status = 'active'", [rows[0].project_id]);
        await recordEvent(client, rows[0].project_id, { actor: author, type: "configuration", summary: "Actors changed", workflowVersion: active.rows[0]?.number ?? null, steps: [{ name: "Save", outcome: "done", detail: `${directory.actors.length} actors.` }] });
      });
    } finally {
      client.release();
    }
    return { ...directory, revision: revision + 1 };
  },
});
