import type pg from "pg";
import { ConnectorLogin, type SystemStatus } from "@nomos/shared";
import type { ConnectorSettings } from "../connectors/settings.js";
import { Problem, parseInput } from "../problem.js";
import type { ProjectSource } from "../projects/projects.js";

const CHECK_LIMIT_MS = 8_000;

/** Why a login did not work, in words that say what to fix. */
function explain(name: string, error: { status?: number; cause?: { code?: string } }): string {
  const code = error.cause?.code ?? "";
  if ([400, 401, 403].includes(error.status ?? 0)) return `${name} refused this account. Check the account and the password.`;
  if (code === "ENOTFOUND" || code === "EAI_AGAIN") return "The NOMOS server cannot find this name in its DNS. Check the address.";
  if (/CERT|SIGNATURE/.test(code)) return "The NOMOS server does not trust the certificate of this address. Install its CA on the host of NOMOS and restart the server.";
  return `${name} did not answer at this address. It must be one that the NOMOS server itself can reach.`;
}

/** Health of what NOMOS depends on, and the login of the Connector. */
export function createSystem(pool: pg.Pool, source: ProjectSource, settings: ConnectorSettings) {
  /** Null when the Connector accepts the login, otherwise why not, in words for a person. */
  async function refusal(login: ConnectorLogin): Promise<string | null> {
    let timer: NodeJS.Timeout | undefined;
    try {
      await Promise.race([source.check(login), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("no answer in time")), CHECK_LIMIT_MS); })]);
      return null;
    } catch (error) {
      process.stderr.write(`nomos system: ${source.name} check failed: ${(error as Error).message}\n`);
      return explain(source.name, error as Error & { status?: number; cause?: { code?: string } });
    } finally {
      clearTimeout(timer);
    }
  }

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
      const login = await settings.read();
      return describe(login, login && (await refusal(login)));
    },

    /** Saves the login only after the Connector accepted it, so a typing mistake never replaces one that works. */
    async connect(input: unknown): Promise<SystemStatus> {
      const login = parseInput(ConnectorLogin, input, "connector-login");
      const problem = await refusal(login);
      if (problem) throw new Problem(422, "connector-refused", `${source.name} is not connected`, `${problem} Nothing was saved.`);
      await settings.save(login);
      return describe(login, null);
    },
  };
}
