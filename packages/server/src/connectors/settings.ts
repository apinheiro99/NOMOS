import type pg from "pg";
import { ConnectorLogin } from "@nomos/shared";

/** The login of one Connector, as saved in Config. The database is the only place it lives. */
export const createConnectorSettings = (pool: pg.Pool, connector: string) => ({
  async read(): Promise<ConnectorLogin | null> {
    const { rows } = await pool.query("SELECT login FROM connector_settings WHERE connector = $1", [connector]);
    return rows.length > 0 ? ConnectorLogin.parse(rows[0].login) : null;
  },
  async save(login: ConnectorLogin): Promise<void> {
    await pool.query("INSERT INTO connector_settings (connector, login) VALUES ($1, $2) ON CONFLICT (connector) DO UPDATE SET login = $2, updated_at = now()", [connector, JSON.stringify(login)]);
  },
});
export type ConnectorSettings = ReturnType<typeof createConnectorSettings>;
