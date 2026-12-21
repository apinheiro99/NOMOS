import type pg from "pg";
import { ConnectorLogin } from "@nomos/shared";
import { Problem } from "../problem.js";
import { seal, unseal } from "../secrets.js";

/** The login of one Connector, as saved in Connectors. The password is encrypted for the Connector that owns it; a row not yet converted still has it in login. */
export const createConnectorSettings = (pool: pg.Pool, connector: string) => ({
  async read(): Promise<ConnectorLogin | null> {
    const { rows } = await pool.query("SELECT login, secret FROM connector_settings WHERE connector = $1", [connector]);
    if (rows.length === 0) return null;
    const { login, secret } = rows[0];
    return ConnectorLogin.parse(secret ? { ...login, password: unseal(secret, connector) } : login);
  },
  async save({ password, ...login }: ConnectorLogin): Promise<void> {
    await pool.query("INSERT INTO connector_settings (connector, login, secret) VALUES ($1, $2, $3) ON CONFLICT (connector) DO UPDATE SET login = $2, secret = $3, updated_at = now()", [connector, JSON.stringify(login), seal(password, connector)]);
  },
});
export type ConnectorSettings = ReturnType<typeof createConnectorSettings>;

/** Encrypts the passwords still saved in clear, one UPDATE per row. Without a usable key they stay and keep working, and the server starts. */
export async function sealConnectorLogins(pool: pg.Pool): Promise<void> {
  const { rows } = await pool.query("SELECT connector, login->>'password' AS password FROM connector_settings WHERE secret IS NULL AND login ? 'password'");
  try {
    for (const { connector, password } of rows) await pool.query("UPDATE connector_settings SET login = login - 'password', secret = $2 WHERE connector = $1 AND secret IS NULL", [connector, seal(password, connector)]);
  } catch (error) {
    if (!(error instanceof Problem)) throw error;
    process.stderr.write(`nomos: the saved Connector login stays in clear text: ${error.message}\n`);
  }
}
