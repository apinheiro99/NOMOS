import { createHash, randomBytes } from "node:crypto";
import type pg from "pg";
import { AgentLeave, AgentLogin, NewAgentToken, type AgentToken, type CreatedAgentToken, type CreatedNotifierToken } from "@nomos/shared";
import type { ConnectorSettings } from "../connectors/settings.js";
import { inTransaction } from "../db/project-lock.js";
import { Problem, parseInput } from "../problem.js";
import type { ProjectSource } from "../projects/projects.js";
import { seal } from "../secrets.js";
import { refusal } from "../system/refusal.js";
import { actorOf, type createActors } from "../actors/actors.js";
import type { AgentLogins } from "./logins.js";

// The token has 256 random bits, so a plain digest is enough: nobody can guess it back, unlike a password.
const digestOf = (token: string) => createHash("sha256").update(token).digest();
const read = (row: { id: string; name: string; created_at: Date; account?: string | null; notifier_created_at?: Date | null; last_wake?: Date | null }): AgentToken => ({ id: row.id, name: row.name, createdAt: row.created_at.toISOString(), account: row.account ?? null, notifierCreatedAt: row.notifier_created_at?.toISOString() ?? null, lastWake: row.last_wake?.toISOString() ?? null });
const SELECT = "SELECT t.id, t.name, t.created_at, CASE WHEN l.agent_id IS NOT NULL THEN t.name END AS account, (SELECT n.created_at FROM notifier_tokens n WHERE n.agent_id = t.id) AS notifier_created_at, (SELECT max(w.woke_at) FROM wake_log w WHERE w.agent = t.name) AS last_wake FROM agent_tokens t LEFT JOIN agent_logins l ON l.agent_id = t.id";

/** The MCP token of each agent: it says who is calling. What the agent may do is in the actors of each project. */
export const createAgents = (pool: pg.Pool, logins: AgentLogins, source: ProjectSource, settings: ConnectorSettings, actors: ReturnType<typeof createActors>) => {
  const one = async (id: string): Promise<AgentToken> => {
    const { rows } = await pool.query(`${SELECT} WHERE t.id::text = $1`, [id]);
    if (rows.length === 0) throw new Problem(404, "agent-not-found", "Agent not found", "This token was already revoked.");
    return read(rows[0]);
  };
  const accepted = async (username: string, password: string): Promise<void> => {
    const connector = await settings.read();
    if (!connector) throw new Problem(409, "connector-not-connected", "Taiga is not connected", "Open Connectors, enter the address and the account of your Taiga, and then type the login of the agent.");
    const problem = await refusal(source, { url: connector.url, username, password });
    if (problem) throw new Problem(422, "agent-login-refused", `${source.name} did not accept this login`, `${problem} Nothing was saved.`);
  };
  /** The projects where this account is an agent actor, read with the same rule as every other place that asks who the agent is. */
  const projectsOf = async (db: Pick<pg.Pool, "query">, names: string[]): Promise<string[][]> => {
    const { rows } = await db.query("SELECT project_id::text AS id, directory->'actors' AS actors FROM actor_directories ORDER BY project_id");
    return names.map((name) => rows.filter((row) => actorOf(row.actors, name)?.kind === "agent").map((row) => row.id as string));
  };
  return {
    async list(): Promise<AgentToken[]> {
      const agents = (await pool.query(`${SELECT} ORDER BY lower(t.name)`)).rows.map(read);
      const projects = await projectsOf(pool, agents.map((a) => a.name));
      return agents.map((a, i) => ({ ...a, projects: projects[i] }));
    },

    /** The token and, with a password, the login: both or nothing. A login the Connector refuses creates nothing. */
    async create(input: unknown, author = "UI"): Promise<CreatedAgentToken> {
      const { name, password, join } = parseInput(NewAgentToken, input, "agent");
      const taken = () => new Problem(409, "agent-exists", "This agent has a token", `${name} already has a token. Revoke it first to create another.`);
      if ((await pool.query("SELECT 1 FROM agent_tokens WHERE lower(name) = lower($1)", [name])).rowCount) throw taken();
      if (password !== undefined) await accepted(name, password);
      const token = ["nomos", randomBytes(32).toString("base64url")].join("_");
      const created = await inTransaction(pool, async (client) => {
        const { rows } = await client.query("INSERT INTO agent_tokens (name, digest) VALUES ($1, $2) ON CONFLICT (lower(name)) DO NOTHING RETURNING id, name, created_at", [name, digestOf(token)]);
        if (rows.length === 0) throw taken();
        if (password !== undefined) await logins.save(rows[0].id, seal(password, rows[0].id), client);
        if (join) await actors.join(client, join.projectId, join.revision, { name, kind: "agent", account: name }, author); // the same transaction: a refusal here leaves no agent and no token
        return read(rows[0]);
      });
      return { ...created, account: password === undefined ? null : created.name, projects: (await projectsOf(pool, [created.name]))[0], token };
    },

    async revoke(id: string): Promise<AgentToken> {
      const { rows } = await pool.query("DELETE FROM agent_tokens WHERE id::text = $1 RETURNING id, name, created_at", [id]); // its login goes with it
      if (rows.length === 0) throw new Problem(404, "agent-not-found", "Agent not found", "This token was already revoked.");
      return read(rows[0]);
    },

    /** The actor leaves the project. Leaving the last one also revokes the token (the login and the notifier go with it), and only when the caller says so. One transaction: a refusal anywhere leaves the actor and the token as they were. */
    async leave(id: string, input: unknown, author = "UI"): Promise<AgentToken> {
      const { projectId, actorId, revision, revoke } = parseInput(AgentLeave, input, "agent-leave");
      return inTransaction(pool, async (client) => {
        const { rows } = await client.query("SELECT id, name, created_at FROM agent_tokens WHERE id::text = $1 FOR UPDATE", [id]);
        if (rows.length === 0) throw new Problem(404, "agent-not-found", "Agent not found", "This token was already revoked.");
        await actors.leave(client, projectId, revision, actorId, author, (actor) => {
          if (actor.kind !== "agent" || actor.account.toLowerCase() !== String(rows[0].name).toLowerCase()) throw new Problem(422, "actor-not-of-agent", "This actor is not that agent", `${actor.name} does not belong to this token. Nothing changed.`);
        });
        const [projects] = await projectsOf(client, [rows[0].name]);
        if (projects.length === 0) {
          if (!revoke) throw new Problem(409, "last-project", "This is the last project of the agent", `Removing ${rows[0].name} here also revokes its token. Confirm it. Nothing changed.`);
          await client.query("DELETE FROM agent_tokens WHERE id = $1", [rows[0].id]); // its login and notifier go with it; a failure here undoes the actor too
        }
        return { ...read(rows[0]), projects };
      });
    },

    /** The agent that holds the token, read on every call so that a revoked token stops at once. */
    async holder(token: string): Promise<{ id: string; name: string } | undefined> {
      return (await pool.query("SELECT id, name FROM agent_tokens WHERE digest = $1", [digestOf(token)])).rows[0];
    },

    /** The credential that only reads the notifications of an agent. It replaces the previous one, and it cannot call MCP. */
    async createNotifier(id: string): Promise<CreatedNotifierToken> {
      const agent = await one(id);
      const token = ["nomos_notify", randomBytes(32).toString("base64url")].join("_");
      await pool.query("INSERT INTO notifier_tokens (agent_id, digest) VALUES ($1, $2) ON CONFLICT (agent_id) DO UPDATE SET digest = $2, created_at = now()", [agent.id, digestOf(token)]);
      return { agentId: agent.id, token };
    },

    async revokeNotifier(id: string): Promise<AgentToken> {
      const agent = await one(id);
      await pool.query("DELETE FROM notifier_tokens WHERE agent_id::text = $1", [id]);
      return agent;
    },

    /** The agent a notification credential belongs to, read on every call so that a revoked one stops at once. */
    async notifierHolder(token: string): Promise<{ id: string; name: string } | undefined> {
      return (await pool.query("SELECT a.id, a.name FROM notifier_tokens n JOIN agent_tokens a ON a.id = n.agent_id WHERE n.digest = $1", [digestOf(token)])).rows[0];
    },

    /** Saved only after the Connector accepts it, at the address of the Connector. The password goes in and never comes out, and the token does not change. */
    async setLogin(id: string, input: unknown): Promise<AgentToken> {
      const agent = await one(id);
      const { username, password } = parseInput(AgentLogin, input, "agent-login");
      if (username.toLowerCase() !== agent.name.toLowerCase()) throw new Problem(422, "agent-login-other-account", "This is another account", `${agent.name} is the account of this agent. To act with another account, add it as a new agent.`);
      await accepted(username, password);
      await logins.save(id, seal(password, id));
      await pool.query("UPDATE agent_tokens SET name = $2 WHERE id = $1", [agent.id, username]); // the account as the Connector writes it
      return { ...agent, name: username, account: username };
    },

    async removeLogin(id: string): Promise<AgentToken> {
      const agent = await one(id);
      await logins.remove(id);
      return { ...agent, account: null };
    },
  };
};
