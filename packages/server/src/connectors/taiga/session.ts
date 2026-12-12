import type { ConnectorLogin } from "@nomos/shared";
import { Problem } from "../../problem.js";
import { TaigaClient } from "./client.js";

/** The client of the login in force. It keeps its Taiga session, and a login saved in Config replaces it without a restart. */
export function taigaSession(settings: { read(): Promise<ConnectorLogin | null> }): () => Promise<TaigaClient> {
  let current: { login: string; client: TaigaClient } | undefined;
  return async () => {
    const login = await settings.read();
    if (!login) throw new Problem(409, "connector-not-connected", "Taiga is not connected", "Open Config, enter the address and the account of your Taiga and try again.");
    const key = JSON.stringify(login);
    if (current?.login !== key) current = { login: key, client: new TaigaClient(login) };
    return current.client;
  };
}
