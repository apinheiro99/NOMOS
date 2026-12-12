import type { ConnectorLogin } from "@nomos/shared";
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

/** Null when the Connector accepts the login, otherwise why not, in words for a person. */
export async function refusal(source: ProjectSource, login: ConnectorLogin): Promise<string | null> {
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
