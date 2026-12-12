import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { Problem } from "./problem.js";

const VERSION = 1, NONCE = 12, TAG = 16;

/** The key lives in the environment of the server, never in the database. The server starts without it: only saving or using a secret needs it. */
function key(): Buffer {
  const raw = process.env.NOMOS_SECRET_KEY;
  if (!raw) throw new Problem(503, "secret-key-missing", "The secret key is missing", "NOMOS_SECRET_KEY is not set on the NOMOS server, so a login cannot be saved or used. Set it (32 random bytes in base64) and restart.");
  const bytes = Buffer.from(raw, "base64");
  if (bytes.length !== 32) throw new Problem(503, "secret-key-invalid", "The secret key is not valid", "NOMOS_SECRET_KEY must be 32 bytes in base64. Fix it on the NOMOS server and restart.");
  return bytes;
}

/** AES-256-GCM: version, nonce, tag, ciphertext. `owner` is authenticated, so a row copied to another owner does not open. */
export function seal(value: string, owner: string): Buffer {
  const nonce = randomBytes(NONCE);
  const cipher = createCipheriv("aes-256-gcm", key(), nonce).setAAD(Buffer.from(owner));
  const body = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return Buffer.concat([Buffer.from([VERSION]), nonce, cipher.getAuthTag(), body]);
}

export function unseal(sealed: Buffer, owner: string): string {
  const k = key();
  try {
    if (sealed[0] !== VERSION || sealed.length < 1 + NONCE + TAG) throw new Error("format");
    const decipher = createDecipheriv("aes-256-gcm", k, sealed.subarray(1, 1 + NONCE)).setAAD(Buffer.from(owner)).setAuthTag(sealed.subarray(1 + NONCE, 1 + NONCE + TAG));
    return Buffer.concat([decipher.update(sealed.subarray(1 + NONCE + TAG)), decipher.final()]).toString("utf8");
  } catch {
    throw new Problem(409, "secret-unreadable", "The saved login cannot be read", "The saved password does not open with the key of this server. Type the login again.");
  }
}
