import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import test, { after } from "node:test";
import { createHttpApi } from "../../ui/src/api/http-api.ts";
import { createMockApi } from "../../ui/src/api/mock-api.ts";
import { ApiError } from "../../ui/src/api/nomos-api.ts";
import { parseNomosHttpConfig, startNomosHttpServer } from "../dist/http.js";
import { createNomosServer } from "../dist/server.js";

// Architecture gate (18B): the UI may not offer an operation that only the mock can do.
// Every operation of the mock API must exist in the real HTTP adapter, and the real server must have a route for it.
const operations = (api: object) => Object.entries(api).flatMap(([group, ops]) => Object.keys(ops as object).map((op) => `${group}.${op}`)).sort();

test("every operation the UI mock offers has a real HTTP operation and a real server route", async () => {
  const http = await startNomosHttpServer(parseNomosHttpConfig({ NOMOS_HTTP_PORT: "0" }), () => createNomosServer());
  after(() => { http.close(); http.closeAllConnections(); });
  const real = createHttpApi(`http://127.0.0.1:${(http.address() as AddressInfo).port}`) as unknown as Record<string, Record<string, (...args: unknown[]) => Promise<unknown>>>;
  const names = operations(createMockApi());
  assert.deepEqual(operations(real), names, "the mock and the HTTP adapter must offer the same operations");
  assert.ok(names.length > 20, "the walk must see the operations");
  // One argument that reads as the number 1 in a path and also carries the fields an operation destructures.
  const arg = Object.assign(Object(1), { version: 1, revision: 1 });
  for (const name of names) {
    const [group, op] = name.split(".");
    // No database here: a route that exists answers 503 database-not-configured, one that does not exists answers 404 not-found.
    const code = await real[group][op](arg, arg, arg, arg, arg).then(() => "ok", (error) => (error instanceof ApiError ? error.problem.code : String(error)));
    assert.notEqual(code, "not-found", `${name} has no route in the server`);
    assert.match(code, /^(ok|database-not-configured)$/, `${name} did not reach a real route: ${code}`);
  }
});
