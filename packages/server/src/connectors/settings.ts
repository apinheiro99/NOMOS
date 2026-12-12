import type pg from "pg";
import { ConnectorLogin } from "@nomos/shared";

/** The login of one Connector. What was saved in Config wins; `initial`, from the environment, only counts until then. */
export const createConnectorSettings = (pool: pg.Pool | undefined, connector: string, initial: ConnectorLogin | null = null) => ({
  async read(): Promise<ConnectorLogin | null> {
    const saved = await pool?.query("SELECT login FROM connector_settings WHERE connector = $1", [connector]);
    return saved?.rows.length ? ConnectorLogin.parse(saved.rows[0].login) : initial;
  },
  async save(login: ConnectorLogin): Promise<void> {
    if (!pool) throw new Error("saving a Connector login needs a database");
    await pool.query("INSERT INTO connector_settings (connector, login) VALUES ($1, $2) ON CONFLICT (connector) DO UPDATE SET login = $2, updated_at = now()", [connector, JSON.stringify(login)]);
  },
});
export type ConnectorSettings = ReturnType<typeof createConnectorSettings>;
