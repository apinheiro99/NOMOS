import type pg from "pg";
import { ConnectorLogin, type SystemStatus } from "@nomos/shared";
import type { ConnectorSettings } from "../connectors/settings.js";
import { Problem, parseInput } from "../problem.js";
import type { ProjectSource } from "../projects/projects.js";
import { refusal } from "./refusal.js";

/** Health of what NOMOS depends on, and the login of the Connector. */
export function createSystem(pool: pg.Pool, source: ProjectSource, settings: ConnectorSettings) {
  async function database(): Promise<SystemStatus["database"]> {
    try {
      const { rows } = await pool.query("SHOW server_version");
      return { status: "ok", detail: `PostgreSQL ${rows[0].server_version}` };
    } catch {
      return { status: "down", detail: "PostgreSQL did not answer" };
    }
  }

  const describe = async (login: ConnectorLogin | null, problem: string | null): Promise<SystemStatus> => ({
    database: await database(),
    connector: {
      id: source.connector, name: source.name, capabilities: source.capabilities, url: login?.url ?? null, username: login?.username ?? null,
      ...(login ? { status: problem ? "down" : "ok", detail: problem ?? "Connected" } : { status: "off", detail: "Not connected yet" }),
    },
  });

  return {
    async status(): Promise<SystemStatus> {
      try {
        const login = await settings.read();
        return await describe(login, login && (await refusal(source, login)));
      } catch (error) {
        // A saved password that does not open: Config still answers, so the login can be typed again.
        if (!(error instanceof Problem)) throw error;
        const status = await describe(null, null);
        return { ...status, connector: { ...status.connector, status: "down", detail: error.message } };
      }
    },

    /** Saves the login only after the Connector accepted it, so a typing mistake never replaces one that works. */
    async connect(input: unknown): Promise<SystemStatus> {
      const login = parseInput(ConnectorLogin, input, "connector-login");
      const problem = await refusal(source, login);
      if (problem) throw new Problem(422, "connector-refused", `${source.name} is not connected`, `${problem} Nothing was saved.`);
      await settings.save(login);
      return describe(login, null);
    },
  };
}
