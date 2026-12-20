import type { ConnectorLogin } from "@nomos/shared";
import { Problem } from "../../problem.js";
import { TaigaClient } from "./client.js";

type Logins = { read(agent: string): Promise<{ name: string; username: string; password: string } | null> };

/**
 * The client of the login in force: the Connector's, or the one of `agent` when it has its own. Each keeps its Taiga session while its login stays the same,
 * and a login or address saved in Connectors replaces it without a restart. A login that fails is never swapped for the Connector's.
 * `verify`: ask Taiga whether it accepts the login of the agent, before something is written with it.
 */
export function taigaSession(settings: { read(): Promise<ConnectorLogin | null> }, logins: Logins) {
  const clients = new Map<string, { key: string; client: TaigaClient }>();
  return async (agent?: string, verify = false): Promise<TaigaClient> => {
    const connector = await settings.read();
    if (!connector) throw new Problem(409, "connector-not-connected", "Taiga is not connected", "Open Connectors, enter the address and the account of your Taiga and try again.");
    const own = agent ? await logins.read(agent) : null;
    // An agent without a login of its own shares the client of the Connector.
    const id = own ? agent! : "";
    if (agent && !own) clients.delete(agent);
    const login = own ? { ...connector, username: own.username, password: own.password } : connector;
    const key = JSON.stringify(login);
    if (clients.get(id)?.key !== key) clients.set(id, { key, client: new TaigaClient(login) });
    const { client } = clients.get(id)!;
    if (own && verify) await client.authenticatedUsername().catch((error: { status?: number }) => {
      throw [400, 401, 403].includes(error.status ?? 0)
        ? new Problem(403, "agent-login-failed", "The login of the agent failed", `Taiga did not accept the login saved for ${own.name} (${own.username}). Type it again in Config, Agents. The account of the Connector was not used. Nothing was written.`)
        : new Problem(502, "agent-login-unchecked", "The login of the agent could not be checked", `Taiga did not answer while checking the login saved for ${own.name}. Nothing was written. The account of the Connector was not used; try again.`);
    });
    return client;
  };
}

/** What the Taiga tools get when the login of the caller cannot be used: every call says why, so the rest of NOMOS keeps working. */
export const refusingClient = (problem: Problem) => new Proxy({}, { get: (_, name) => (name === "then" ? undefined : async () => { throw problem; }) }) as TaigaClient;
