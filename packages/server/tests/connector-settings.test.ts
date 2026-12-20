import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";
import { createConnectorSettings, sealConnectorLogins } from "../dist/connectors/settings.js";
import { taigaProjectSource } from "../dist/connectors/taiga/projects.js";
import { taigaSession } from "../dist/connectors/taiga/session.js";
import { migrate } from "../dist/db/migrate.js";
import { createSystem } from "../dist/system/system.js";
import { createUseCases } from "../dist/use-cases.js";
import { needsDatabase, withDatabase } from "./support/pg.ts";

process.env.NOMOS_SECRET_KEY ??= Buffer.alloc(32, 7).toString("base64");

test("each way of failing says what to fix", async () => {
  const failing = async (error: object) => {
    const source = { ...taigaProjectSource(async () => { throw new Error("unused"); }), check: () => Promise.reject(Object.assign(new Error("fetch failed"), error)) };
    const system = createSystem({ query: async () => ({ rows: [{ server_version: "18" }] }) } as never, source, { read: async () => ({ url: "https://taiga.example.com", username: "u", password: "p" }), save: async () => {} });
    return (await system.status()).connector.detail;
  };
  for (const code of ["SELF_SIGNED_CERT_IN_CHAIN", "UNABLE_TO_VERIFY_LEAF_SIGNATURE", "CERT_HAS_EXPIRED", "ERR_TLS_CERT_ALTNAME_INVALID"]) assert.match(await failing({ cause: { code } }), /does not trust the certificate/);
  assert.match(await failing({ cause: { code: "ENOTFOUND" } }), /DNS/);
  assert.match(await failing({ cause: { code: "ECONNREFUSED" } }), /did not answer/);
  assert.match(await failing({ status: 401 }), /refused this account/);
});

/** A Taiga that accepts one password. */
async function startTaiga(name: string) {
  const http = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    const answer = (status: number, value: unknown) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(value));
    if (req.url === "/api/v1/auth") return JSON.parse(body).password === "right" ? answer(200, { auth_token: "t", refresh: "r" }) : answer(401, { detail: "no" });
    if (req.url === "/api/v1/users/me") return answer(200, { id: 7, username: "helper" });
    if (req.url?.startsWith("/api/v1/projects?")) return answer(200, [{ id: 1, name }]);
    return answer(200, []);
  });
  await new Promise<void>((resolve) => http.listen(0, "127.0.0.1", resolve));
  return { url: `http://127.0.0.1:${(http.address() as AddressInfo).port}`, close: () => { http.close(); http.closeAllConnections(); } };
}

test("a login saved in Config takes effect without a restart and survives one", needsDatabase, () => withDatabase(async (pool) => {
  await migrate(pool);
  const [first, second] = await Promise.all([startTaiga("First"), startTaiga("Second")]);
  try {
    const start = () => {
      const settings = createConnectorSettings(pool, "taiga");
      return createUseCases(pool, taigaProjectSource(taigaSession(settings)), settings);
    };
    const login = (url: string, password = "right") => ({ url, username: "helper", password });
    const names = async (use: ReturnType<typeof start>) => (await use.projects.available()).map((p) => p.name);
    const refused = (code: string, detail: RegExp) => (error: unknown) => (error as { code: string }).code === code && detail.test((error as Error).message);

    const use = start();
    assert.equal((await use.system.status()).connector.status, "off");
    await assert.rejects(use.projects.available(), refused("connector-not-connected", /Open Connectors/));

    await use.system.connect(login(first.url));
    assert.deepEqual(await names(use), ["First"]);
    await assert.rejects(use.system.connect(login(second.url, "wrong")), refused("connector-refused", /refused this account.*Nothing was saved/));
    await assert.rejects(use.system.connect(login("http://127.0.0.1:1")), refused("connector-refused", /did not answer at this address/));
    await assert.rejects(use.system.connect(login("http://taiga.invalid")), refused("connector-refused", /cannot find this name/));
    await assert.rejects(use.system.connect(login("ftp://taiga.example.com")), refused("invalid-connector-login", /http/));
    assert.deepEqual(await names(use), ["First"]);

    assert.equal((await use.system.connect(login(`${second.url}/`))).connector.url, second.url);
    assert.deepEqual(await names(use), ["Second"]);
    assert.deepEqual(await names(start()), ["Second"]);

    second.close();
    const { connector, database } = await use.system.status();
    assert.deepEqual([connector.status, connector.url, database.status], ["down", second.url, "ok"]);
  } finally {
    first.close();
    second.close();
  }
}));

test("the password of the Connector is encrypted, and an old clear one is converted once", needsDatabase, () => withDatabase(async (pool) => {
  await migrate(pool);
  const settings = createConnectorSettings(pool, "taiga");
  const word = "disposable-word";
  const login = { url: "https://taiga.example.com", username: "helper", password: word };
  const stored = async () => (await pool.query("SELECT login, secret FROM connector_settings WHERE connector = 'taiga'")).rows[0];

  await settings.save(login);
  assert.deepEqual(await settings.read(), login);
  assert.deepEqual((await stored()).login, { url: login.url, username: login.username });
  assert.ok(!(await pool.query("SELECT 1 FROM connector_settings WHERE login::text LIKE '%' || $1 || '%' OR encode(secret, 'escape') LIKE '%' || $1 || '%'", [word])).rowCount);

  // An old row, with the password in clear text.
  const old = JSON.stringify(login);
  await pool.query("UPDATE connector_settings SET login = $1, secret = NULL", [old]);
  const key = process.env.NOMOS_SECRET_KEY;
  delete process.env.NOMOS_SECRET_KEY;
  try {
    await sealConnectorLogins(pool); // no key: the server starts and the clear password keeps working
    assert.equal((await stored()).login.password, login.password);
    assert.deepEqual(await settings.read(), login);
    await assert.rejects(settings.save(login), (error) => (error as { code: string }).code === "secret-key-missing");
  } finally {
    process.env.NOMOS_SECRET_KEY = key;
  }
  await sealConnectorLogins(pool);
  const converted = await stored();
  assert.deepEqual(converted.login, { url: login.url, username: login.username });
  assert.deepEqual(await settings.read(), login);
  await sealConnectorLogins(pool); // a second time changes nothing
  assert.deepEqual((await stored()).secret, converted.secret);

  process.env.NOMOS_SECRET_KEY = Buffer.alloc(32, 9).toString("base64");
  try {
    await assert.rejects(settings.read(), (error) => (error as { code: string }).code === "secret-unreadable");
  } finally {
    process.env.NOMOS_SECRET_KEY = key;
  }
}));
