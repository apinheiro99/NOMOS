import { createHash, randomBytes } from "node:crypto";
import type pg from "pg";
import { AgentLogin, NewAgentToken, type AgentToken, type CreatedAgentToken, type CreatedNotifierToken } from "@nomos/shared";
import type { ConnectorSettings } from "../connectors/settings.js";
import { Problem, parseInput } from "../problem.js";
import type { ProjectSource } from "../projects/projects.js";
import { seal } from "../secrets.js";
import { refusal } from "../system/refusal.js";
import type { AgentLogins } from "./logins.js";

// The token has 256 random bits, so a plain digest is enough: nobody can guess it back, unlike a password.
const digestOf = (token: string) => createHash("sha256").update(token).digest();
const read = (row: { id: string; name: string; created_at: Date; account?: string | null }): AgentToken => ({ id: row.id, name: row.name, createdAt: row.created_at.toISOString(), account: row.account ?? null });
const SELECT = "SELECT t.id, t.name, t.created_at, l.username AS account FROM agent_tokens t LEFT JOIN agent_logins l ON l.agent_id = t.id";

/** The MCP token of each agent: it says who is calling. What the agent may do is in the actors of each project. */
export const createAgents = (pool: pg.Pool, logins: AgentLogins, source: ProjectSource, settings: ConnectorSettings) => {
  const one = async (id: string): Promise<AgentToken> => {
    const { rows } = await pool.query(`${SELECT} WHERE t.id::text = $1`, [id]);
    if (rows.length === 0) throw new Problem(404, "agent-not-found", "Agent not found", "This token was already revoked.");
    return read(rows[0]);
  };
  return {
    async list(): Promise<AgentToken[]> {
      return (await pool.query(`${SELECT} ORDER BY lower(t.name)`)).rows.map(read);
    },

    async create(input: unknown): Promise<CreatedAgentToken> {
      const { name } = parseInput(NewAgentToken, input, "agent");
      const token = ["nomos", randomBytes(32).toString("base64url")].join("_");
      const { rows } = await pool.query("INSERT INTO agent_tokens (name, digest) VALUES ($1, $2) ON CONFLICT (lower(name)) DO NOTHING RETURNING id, name, created_at", [name, digestOf(token)]);
      if (rows.length === 0) throw new Problem(409, "agent-exists", "This agent has a token", `${name} already has a token. Revoke it first to create another.`);
      return { ...read(rows[0]), token };
    },

    async revoke(id: string): Promise<AgentToken> {
      const { rows } = await pool.query("DELETE FROM agent_tokens WHERE id::text = $1 RETURNING id, name, created_at", [id]); // its login goes with it
      if (rows.length === 0) throw new Problem(404, "agent-not-found", "Agent not found", "This token was already revoked.");
      return read(rows[0]);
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

    /** Saved only after the Connector accepts it, at the address of the Connector. The password goes in and never comes out. */
    async setLogin(id: string, input: unknown): Promise<AgentToken> {
      const agent = await one(id);
      const connector = await settings.read();
      if (!connector) throw new Problem(409, "connector-not-connected", "Taiga is not connected", "Open Connectors, enter the address and the account of your Taiga, and then type the login of the agent.");
      const { username, password } = parseInput(AgentLogin, input, "agent-login");
      const sealed = seal(password, id);
      const problem = await refusal(source, { url: connector.url, username, password });
      if (problem) throw new Problem(422, "agent-login-refused", `${source.name} did not accept this login`, `${problem} Nothing was saved.`);
      await logins.save(id, username, sealed);
      return { ...agent, account: username };
    },

    async removeLogin(id: string): Promise<AgentToken> {
      const agent = await one(id);
      await logins.remove(id);
      return { ...agent, account: null };
    },
  };
};
