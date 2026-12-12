import { createHash, randomBytes } from "node:crypto";
import type pg from "pg";
import { NewAgentToken, type AgentToken, type CreatedAgentToken } from "@nomos/shared";
import { Problem, parseInput } from "../problem.js";

// The token has 256 random bits, so a plain digest is enough: nobody can guess it back, unlike a password.
const digestOf = (token: string) => createHash("sha256").update(token).digest();
const read = (row: { id: string; name: string; created_at: Date }): AgentToken => ({ id: row.id, name: row.name, createdAt: row.created_at.toISOString() });

/** The MCP token of each agent: it says who is calling. What the agent may do is in the actors of each project. */
export const createAgents = (pool: pg.Pool) => ({
  async list(): Promise<AgentToken[]> {
    return (await pool.query("SELECT id, name, created_at FROM agent_tokens ORDER BY lower(name)")).rows.map(read);
  },

  async create(input: unknown): Promise<CreatedAgentToken> {
    const { name } = parseInput(NewAgentToken, input, "agent");
    const token = ["nomos", randomBytes(32).toString("base64url")].join("_");
    const { rows } = await pool.query("INSERT INTO agent_tokens (name, digest) VALUES ($1, $2) ON CONFLICT (lower(name)) DO NOTHING RETURNING id, name, created_at", [name, digestOf(token)]);
    if (rows.length === 0) throw new Problem(409, "agent-exists", "This agent has a token", `${name} already has a token. Revoke it first to create another.`);
    return { ...read(rows[0]), token };
  },

  async revoke(id: string): Promise<AgentToken> {
    const { rows } = await pool.query("DELETE FROM agent_tokens WHERE id::text = $1 RETURNING id, name, created_at", [id]);
    if (rows.length === 0) throw new Problem(404, "agent-not-found", "Agent not found", "This token was already revoked.");
    return read(rows[0]);
  },

  /** Name of the agent that holds the token, read on every call so that a revoked token stops at once. */
  async holder(token: string): Promise<string | undefined> {
    return (await pool.query("SELECT name FROM agent_tokens WHERE digest = $1", [digestOf(token)])).rows[0]?.name;
  },
});
