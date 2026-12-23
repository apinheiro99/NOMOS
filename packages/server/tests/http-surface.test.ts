import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { request } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import test, { after } from "node:test";
import { parseNomosHttpConfig, startNomosHttpServer } from "../dist/http.js";
import { isTrustedHost, parseAllowlist } from "../dist/network.js";
import { createNomosServer } from "../dist/server.js";

const uiRoot = mkdtempSync(path.join(tmpdir(), "nomos-ui-"));
mkdirSync(path.join(uiRoot, "assets"));
writeFileSync(path.join(uiRoot, "index.html"), "<title>NOMOS</title>");
writeFileSync(path.join(uiRoot, "assets", "app-abc123.js"), "1");
writeFileSync(path.join(uiRoot, "secret.txt"), "not served");

async function start(env: NodeJS.ProcessEnv) {
  const http = await startNomosHttpServer(parseNomosHttpConfig({ NOMOS_HTTP_PORT: "0", NOMOS_UI_ROOT: uiRoot, ...env }), () => createNomosServer());
  after(() => http.close());
  return `http://127.0.0.1:${(http.address() as { port: number }).port}`;
}

const EXTERNAL = { NOMOS_HTTP_HOST: "0.0.0.0", NOMOS_HTTP_ALLOW_NON_LOOPBACK: "1" };
const initialize = {
  method: "POST",
  headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
  body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "x", version: "1" } } }),
};

// fetch() does not let a test forge Host, so these go through node:http.
const statusWithHost = (base: string, host: string, path = "/") =>
  new Promise<number | undefined>((resolve, reject) => {
    request(base, { path, headers: { host } }, (res) => { res.resume(); resolve(res.statusCode); }).on("error", reject).end();
  });

test("regression: /mcp without a token does not exist on an external bind", async () => {
  const open = await start(EXTERNAL);
  assert.equal((await fetch(`${open}/mcp`, initialize)).status, 404);
  const local = await start({});
  assert.equal((await fetch(`${local}/mcp`, initialize)).status, 200);
});

test("with a database /mcp always asks for a token, on any bind; no database token means anonymous", async () => {
  const withDb = { DATABASE_URL: "postgres://placeholder/none" };
  for (const env of [{ ...EXTERNAL, ...withDb }, withDb]) {
    const base = await start(env);
    assert.equal((await fetch(`${base}/mcp`, initialize)).status, 401);
    assert.equal((await fetch(`${base}/mcp`, { ...initialize, headers: { ...initialize.headers, authorization: "Bearer plainword" } })).status, 401);
  }
  const preview = await start({});
  assert.equal((await fetch(`${preview}/mcp`, { ...initialize, headers: { ...initialize.headers, authorization: "Bearer plainword" } })).status, 401);
});

test("probes answer anyone and report the build; the UI and the API answer only listed networks", async () => {
  const base = await start({ ...EXTERNAL, NOMOS_BUILD: "v2026.12.000001", NOMOS_BUILD_COMMIT: "abc" });
  assert.equal((await fetch(`${base}/livez`)).status, 200);
  assert.deepEqual(await (await fetch(`${base}/readyz`)).json(), { status: "ready", build: "v2026.12.000001", commit: "abc" });
  for (const p of ["/", "/assets/app-abc123.js", "/api/v1/projects"]) {
    assert.equal((await fetch(base + p, { headers: { "x-forwarded-for": "127.0.0.1" } })).status, 403, p);
  }
  const allowed = await start({ ...EXTERNAL, NOMOS_ADMIN_ALLOW_FROM: "127.0.0.1" });
  assert.equal((await fetch(allowed)).status, 200);
});

test("Taiga webhook: each valid delivery is kept whole outside the application, and every refusal keeps nothing", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "nomos-webhook-"));
  const post = (base: string, body: string, type = "application/json") => fetch(`${base}/taiga-webhook`, { method: "POST", headers: { "content-type": type }, body }).then((r) => r.status);
  const base = await start({ ...EXTERNAL, NOMOS_WEBHOOK_DIR: dir });
  assert.equal(await post(base, '{"n":1}'), 204);
  assert.equal(await post(base, '{"n":1}'), 204);
  assert.equal((await fetch(`${base}/taiga-webhook`)).status, 405);
  assert.equal(await post(base, "{}", "text/plain"), 415);
  assert.equal(await post(base, "x".repeat(1024 * 1024 + 1)), 413);
  const kept = await readdir(path.join(dir, "raw"));
  assert.equal(kept.length, 2);
  for (const name of kept) assert.equal(await readFile(path.join(dir, "raw", name), "utf8"), '{"n":1}');
  // The same body twice is one unknown; a known one delivered twice is one event.
  assert.equal((await readdir(path.join(dir, "unknown"))).length, 1);
  const known = await readFile(path.resolve(import.meta.dirname, "fixtures/taiga-webhook/task-status.json"), "utf8");
  assert.equal(await post(base, known), 204);
  assert.equal(await post(base, JSON.stringify(Object.fromEntries(Object.entries(JSON.parse(known)).reverse()))), 204);
  assert.equal((await readdir(path.join(dir, "events"))).length, 1);

  assert.equal(await post(await start(EXTERNAL), "{}"), 503);
  await writeFile(path.join(dir, "file"), "");
  assert.equal(await post(await start({ ...EXTERNAL, NOMOS_WEBHOOK_DIR: path.join(dir, "file") }), "{}"), 500);
  assert.throws(() => parseNomosHttpConfig({ NOMOS_WEBHOOK_DIR: "temp" }), /absolute/);
  assert.throws(() => parseNomosHttpConfig({ NOMOS_WEBHOOK_DIR: path.resolve(import.meta.dirname, "../temp") }), /outside/);
  await rm(dir, { recursive: true });
});

test("OAuth protected-resource discovery is a 404 from any network; everything else stays gated and /mcp auth is unchanged", async () => {
  const withDb = { DATABASE_URL: "postgres://placeholder/none" };
  const discovery = ["/.well-known/oauth-protected-resource", "/.well-known/oauth-protected-resource/mcp"];
  for (const env of [{ ...EXTERNAL, ...withDb }, { ...EXTERNAL, ...withDb, NOMOS_ADMIN_ALLOW_FROM: "127.0.0.1" }]) {
    const base = await start(env);
    for (const p of discovery) assert.equal((await fetch(base + p)).status, 404, p);
  }
  const outside = await start({ ...EXTERNAL, ...withDb });
  for (const p of ["/", "/api/v1/projects", "/.well-known/oauth-authorization-server", "/.well-known/other", "/.well-known/oauth-protected-resource/other"]) {
    assert.equal((await fetch(outside + p)).status, 403, p);
  }
  assert.equal((await fetch(`${outside}/mcp`, initialize)).status, 401);
  assert.equal((await fetch(`${outside}/mcp`, { ...initialize, headers: { ...initialize.headers, authorization: "Bearer wrong" } })).status, 401);
  const local = await start({});
  assert.equal((await fetch(`${local}/mcp`, initialize)).status, 200);
});

test("the UI is served with a strict policy and nothing outside it is reachable", async () => {
  const base = await start({});
  const index = await fetch(base);
  assert.match(await index.text(), /NOMOS/);
  assert.match(index.headers.get("content-security-policy") ?? "", /default-src 'self'.*frame-ancestors 'none'/);
  assert.equal(index.headers.get("x-content-type-options"), "nosniff");
  assert.equal(index.headers.get("cache-control"), "no-cache");
  assert.match((await fetch(`${base}/assets/app-abc123.js`)).headers.get("cache-control") ?? "", /immutable/);
  for (const p of ["/secret.txt", "/assets/..%2fsecret.txt", "/assets/nope.js"]) assert.equal((await fetch(base + p)).status, 404, p);
  assert.equal((await fetch(base, { method: "POST" })).status, 405);
});

test("a foreign Host name is refused, so DNS rebinding cannot reach the UI", async () => {
  const base = await start({ NOMOS_ALLOWED_HOSTS: "nomos.example.com" });
  assert.equal(await statusWithHost(base, "evil.example.com"), 403);
  assert.equal(await statusWithHost(base, "nomos.example.com:8800"), 200);
});

test("regression: a malformed request target is a 400, not a crash", async () => {
  const base = await start({});
  assert.equal(await statusWithHost(base, "localhost", "//"), 400);
  assert.equal((await fetch(`${base}/livez`)).status, 200);
});

test("API writes need the same origin and a JSON body; errors are problem+json", async () => {
  const base = await start({});
  const write = (headers: Record<string, string>) => fetch(`${base}/api/v1/nope`, { method: "POST", headers, body: "{}" });
  const json = { "content-type": "application/json" };
  assert.equal((await write(json)).status, 403);
  assert.equal((await write({ ...json, origin: "https://evil.example.com" })).status, 403);
  assert.equal((await write({ origin: base, "content-type": "text/plain" })).status, 415);
  const missing = await write({ ...json, origin: base });
  assert.equal(missing.status, 404);
  assert.equal(missing.headers.get("content-type"), "application/problem+json");
  assert.equal((await missing.json()).code, "not-found");
});

test("the allowlist understands addresses and ranges, and refuses typos", () => {
  const allow = parseAllowlist("203.0.113.0/24, 2001:db8::1");
  assert.equal(allow("203.0.113.9"), true);
  assert.equal(allow("::ffff:203.0.113.9"), true);
  assert.equal(allow("2001:db8::1"), true);
  assert.equal(allow("203.0.114.1"), false);
  assert.equal(allow(undefined), false);
  assert.equal(parseAllowlist("")("127.0.0.1"), false);
  for (const bad of ["nope", "203.0.113.0/33", "203.0.113.0/", "203.0.113.0/8/8"]) assert.throws(() => parseAllowlist(bad), /NOMOS_ADMIN_ALLOW_FROM/, bad);
  assert.equal(isTrustedHost("[::1]:8800", []), true);
  assert.equal(isTrustedHost(undefined, []), false);
});

test("the Chrome extension is a ZIP of the notifier package, offered to listed networks only and by GET only", async () => {
  const root = mkdtempSync(path.join(tmpdir(), "nomos-extension-"));
  mkdirSync(path.join(root, "dist", "chrome"), { recursive: true });
  writeFileSync(path.join(root, "manifest.json"), '{"name":"x"}');
  writeFileSync(path.join(root, "popup.html"), "<p>popup</p>");
  writeFileSync(path.join(root, "dist", "chrome", "background.js"), "export {};");
  writeFileSync(path.join(root, "dist", "chrome", "background.js.map"), "not shipped");
  const base = await start({ NOMOS_EXTENSION_ROOT: root });
  const answer = await fetch(`${base}/chrome-extension.zip`);
  assert.equal(answer.status, 200);
  assert.equal(answer.headers.get("content-type"), "application/zip");
  assert.match(answer.headers.get("content-disposition") ?? "", /attachment; filename="nomos-chrome-extension\.zip"/);
  const bytes = Buffer.from(await answer.arrayBuffer());
  assert.equal(bytes.readUInt32LE(0), 0x04034b50);
  for (const name of ["manifest.json", "popup.html", "dist/chrome/background.js"]) assert.ok(bytes.includes(Buffer.from(name)), name);
  assert.ok(!bytes.includes(Buffer.from("not shipped")));
  assert.equal((await fetch(`${base}/chrome-extension.zip`, { method: "POST" })).status, 405);
  assert.equal((await fetch(`${await start({ ...EXTERNAL, NOMOS_EXTENSION_ROOT: root })}/chrome-extension.zip`, { headers: { "x-forwarded-for": "127.0.0.1" } })).status, 403);
  assert.equal((await fetch(`${await start({ NOMOS_EXTENSION_ROOT: path.join(root, "missing") })}/chrome-extension.zip`)).status, 404);
});

/** The entries of a ZIP written without compression, as `zip` writes it. */
function unzipStored(bytes: Buffer): [string, Buffer][] {
  const entries: [string, Buffer][] = [];
  for (let at = 0; bytes.readUInt32LE(at) === 0x04034b50; ) {
    const size = bytes.readUInt32LE(at + 18), name = at + 30, data = name + bytes.readUInt16LE(at + 26) + bytes.readUInt16LE(at + 28);
    entries.push([bytes.toString("utf8", name, name + bytes.readUInt16LE(at + 26)), bytes.subarray(data, data + size)]);
    at = data + size;
  }
  return entries;
}

// The contract is with Claude Code, which reads the unpacked folder: names in the ZIP would not show a missing import.
test("the downloaded Claude Code plugin unpacks into a marketplace whose mod loads with all it imports", async () => {
  const answer = await fetch(`${await start({})}/claude-plugin.zip`);
  assert.equal(answer.status, 200);
  assert.match(answer.headers.get("content-disposition") ?? "", /filename="nomos-claude-plugin\.zip"/);
  const folder = mkdtempSync(path.join(tmpdir(), "nomos-plugin-"));
  after(() => rm(folder, { recursive: true, force: true }));
  for (const [name, data] of unzipStored(Buffer.from(await answer.arrayBuffer()))) {
    mkdirSync(path.dirname(path.join(folder, name)), { recursive: true });
    writeFileSync(path.join(folder, name), data);
  }
  const json = async (name: string) => JSON.parse(await readFile(path.join(folder, name), "utf8"));
  const [plugin] = (await json(".claude-plugin/marketplace.json")).plugins;
  assert.equal(plugin.name, (await json(".claude-plugin/plugin.json")).name);
  const [module] = (await json("hooks/hooks.json")).modules;
  assert.equal(typeof (await import(path.join(folder, "hooks", module))).register, "function");
  assert.equal((await fetch(`${await start(EXTERNAL)}/claude-plugin.zip`, { headers: { "x-forwarded-for": "127.0.0.1" } })).status, 403);
});

test("a machine outside the admin networks downloads the plugin with a notifier token, and only the plugin", async () => {
  const use = { agents: { notifierHolder: async (sent: string) => (sent === "known" ? { name: "claude" } : undefined) } };
  const http = await startNomosHttpServer(parseNomosHttpConfig({ NOMOS_HTTP_PORT: "0", NOMOS_UI_ROOT: uiRoot, ...EXTERNAL }), () => createNomosServer(), undefined, use as never);
  after(() => http.close());
  const get = (file: string, token?: string) => fetch(`http://127.0.0.1:${(http.address() as { port: number }).port}/${file}`, token ? { headers: { authorization: `Bearer ${token}` } } : {});
  assert.equal((await get("claude-plugin.zip", "known")).status, 200);
  assert.equal((await get("claude-plugin.zip", "unknown")).status, 401);
  assert.equal((await get("claude-plugin.zip")).status, 403);
  assert.equal((await get("chrome-extension.zip", "known")).status, 403);
  assert.equal((await get("", "known")).status, 403);
});
