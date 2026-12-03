import assert from "node:assert/strict";
import test from "node:test";
import { credentialsFromEnv } from "../dist/nomos/connectors/taiga/client.js";
import { safeDiagnostics } from "../dist/nomos/connectors/taiga/errors.js";
import { sanitizeResponse } from "../dist/nomos/connectors/taiga/sanitize.js";
import { UUID_RE, isReservedName, uuidv7 } from "../dist/nomos/connectors/taiga/identity.js";

test("Taiga connector credentials keep actor suffix behavior without workflow imports", () => {
  const env = {
    TAIGA_URL: "https://taiga.example.com",
    TAIGA_USERNAME_GPT: "gpt-user",
    TAIGA_PASSWORD_GPT: "<your-password>",
  };
  assert.deepEqual(credentialsFromEnv(env, "gpt"), {
    url: "https://taiga.example.com",
    username: "gpt-user",
    password: "<your-password>",
  });
});

test("Taiga connector sanitizer preserves the proven response contract", () => {
  assert.deepEqual(sanitizeResponse({ id: 1, description: "x", description_html: "<p>x</p>", backlog_order: 9 }), { id: 1, description: "x" });
  assert.deepEqual(sanitizeResponse({ backlog_order: 9 }, ["backlog_order"]), { backlog_order: 9 });
});

test("Taiga connector errors never copy upstream field values", () => {
  const sentinel = "do-not-leak-this-value";
  const diag = safeDiagnostics(JSON.stringify({ _error_type: "taiga.BadRequest", subject: [sentinel] }));
  assert.equal(diag, "code=taiga.BadRequest; fields=subject");
  assert.equal(diag.includes(sentinel), false);
});

test("Taiga connector identity keeps UUIDv7 and reserved-name contracts", () => {
  const value = uuidv7(1_700_000_000_000, new Uint8Array(10).fill(1));
  assert.equal(UUID_RE.test(value), true);
  assert.equal(isReservedName(" UUID "), true);
  assert.equal(isReservedName("identity"), false);
});
