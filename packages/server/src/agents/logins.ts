import type pg from "pg";
import { Problem } from "../problem.js";
import { unseal } from "../secrets.js";

/** The Connector login of each agent: its account is the name of the agent. The password is encrypted for the agent that owns it. */
export const createAgentLogins = (pool: pg.Pool) => ({
  /** Null when the agent has none. A login that cannot be opened is refused with the name of its agent, never replaced by another. */
  async read(id: string): Promise<{ name: string; username: string; password: string } | null> {
    const { rows } = await pool.query("SELECT a.name, l.secret FROM agent_logins l JOIN agent_tokens a ON a.id = l.agent_id WHERE l.agent_id::text = $1", [id]);
    if (rows.length === 0) return null;
    const { name, secret } = rows[0];
    try {
      return { name, username: name, password: unseal(secret, id) };
    } catch (error) {
      if (!(error instanceof Problem)) throw error;
      throw new Problem(error.status, error.code, error.title, `The Connector login of ${name}: ${error.message} It does not fall back to the account of the Connector.`);
    }
  },
  /** `db`: the transaction that creates the agent, when it is one. */
  async save(id: string, sealed: Buffer, db: pg.Pool | pg.PoolClient = pool): Promise<void> {
    await db.query("INSERT INTO agent_logins (agent_id, secret) VALUES ($1, $2) ON CONFLICT (agent_id) DO UPDATE SET secret = $2, updated_at = now()", [id, sealed]);
  },
  async remove(id: string): Promise<void> {
    await pool.query("DELETE FROM agent_logins WHERE agent_id::text = $1", [id]);
  },
});
export type AgentLogins = ReturnType<typeof createAgentLogins>;
