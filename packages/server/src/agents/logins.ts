import type pg from "pg";
import { Problem } from "../problem.js";
import { unseal } from "../secrets.js";

/** The Connector login of each agent. The password is encrypted for the agent that owns it. */
export const createAgentLogins = (pool: pg.Pool) => ({
  /** Null when the agent has none. A login that cannot be opened is refused with the name of its agent, never replaced by another. */
  async read(id: string): Promise<{ name: string; username: string; password: string } | null> {
    const { rows } = await pool.query("SELECT a.name, l.username, l.secret FROM agent_logins l JOIN agent_tokens a ON a.id = l.agent_id WHERE l.agent_id::text = $1", [id]);
    if (rows.length === 0) return null;
    const { name, username, secret } = rows[0];
    try {
      return { name, username, password: unseal(secret, id) };
    } catch (error) {
      if (!(error instanceof Problem)) throw error;
      throw new Problem(error.status, error.code, error.title, `The Connector login of ${name}: ${error.message} It does not fall back to the account of the Connector.`);
    }
  },
  async save(id: string, username: string, sealed: Buffer): Promise<void> {
    await pool.query("INSERT INTO agent_logins (agent_id, username, secret) VALUES ($1, $2, $3) ON CONFLICT (agent_id) DO UPDATE SET username = $2, secret = $3, updated_at = now()", [id, username, sealed]);
  },
  async remove(id: string): Promise<void> {
    await pool.query("DELETE FROM agent_logins WHERE agent_id::text = $1", [id]);
  },
});
export type AgentLogins = ReturnType<typeof createAgentLogins>;
