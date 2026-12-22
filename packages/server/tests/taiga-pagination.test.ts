import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { DEFAULT_TEMPLATE } from "@nomos/shared";
import { TaigaClient } from "../dist/connectors/taiga/client.js";
import { uuidAttributeId } from "../dist/connectors/taiga/identity.js";
import { taigaProjectSource } from "../dist/connectors/taiga/projects.js";
import { applyTemplate } from "../dist/connectors/taiga/template.js";
import { registerHistoryTools } from "../dist/connectors/taiga/tools/history.js";

// Taiga answers a list 30 rows a page (x-pagination-next says there is more) unless x-disable-pagination is sent.
const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

function taiga(lists: Record<string, unknown>) {
  const writes: string[] = [];
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(String(url));
    if (u.pathname.endsWith("/auth")) return new Response(JSON.stringify({ auth_token: "t", refresh: "r" }));
    if ((init.method ?? "GET") !== "GET") writes.push(`${init.method} ${u.pathname}`);
    const data = lists[u.pathname.replace(/^.*\/api\/v1/, "")] ?? [];
    if (!Array.isArray(data) || new Headers(init.headers).has("x-disable-pagination")) return new Response(JSON.stringify(data));
    const page = Number(u.searchParams.get("page") ?? 1);
    const headers: Record<string, string> = data.length > page * 30 ? { "x-pagination-next": "next" } : {};
    return new Response(JSON.stringify(data.slice((page - 1) * 30, page * 30)), { headers });
  };
  return { client: new TaigaClient({ url: "http://taiga.invalid", username: "u", password: "p" }), writes };
}
const rows = <T>(n: number, row: (i: number) => T) => Array.from({ length: n }, (_, i) => row(i + 1));

test("task context reads every comment, across the page boundary", async () => {
  for (const n of [0, 30, 31, 61]) {
    const { client } = taiga({ "/tasks/7": { description: "d" }, "/history/task/7": rows(n, (i) => ({ comment: `c${i}` })) });
    const { comments } = await taigaProjectSource(async () => client).taskContext("1", { id: "7" } as never);
    assert.deepEqual(comments, rows(n, (i) => `c${i}`), `${n} entries`);
  }
});

test("the UUID definition is found beyond the first page, never created twice", async () => {
  const { client, writes } = taiga({ "/task-custom-attributes": [...rows(30, (i) => ({ id: i, name: `a${i}` })), { id: 99, name: "UUID" }] });
  assert.equal(await uuidAttributeId(client, "task", 1, true), 99);
  assert.deepEqual(writes, []);
});

test("the template plan sees every existing status, not only the first page", async () => {
  const statuses = rows(31, (i) => ({ name: `S${i}`, color: "#000000", closed: false }));
  const { client } = taiga({ "/projects/1": {}, "/issue-statuses": statuses.map((s, i) => ({ id: i + 1, name: s.name, color: s.color, is_closed: false, order: i + 1 })) });
  const { profile } = await applyTemplate(client, 1, { ...DEFAULT_TEMPLATE, issueStatuses: statuses });
  const ops = profile.resources.find((r) => r.resource === "issue-statuses")!.ops;
  assert.deepEqual(ops.filter((o) => o.op === "create" || o.op === "delete"), []);
});

test("a cut history says so and the next page completes it, with no gap or duplicate", async () => {
  const { client } = taiga({ "/history/task/7": rows(31, (i) => ({ id: i })) });
  const tools: Record<string, (a: object) => Promise<{ content: { text: string }[] }>> = {};
  registerHistoryTools({ tool: (name: string, ...rest: unknown[]) => { tools[name] = rest.at(-1) as never; } } as unknown as McpServer, client);
  const read = async (page?: number) => JSON.parse((await tools.taiga_task_history({ id: 7, page })).content[0].text);
  const first = await read();
  assert.equal(first.has_more, true);
  const second = await read(first.next_page);
  assert.equal(second.has_more, false);
  assert.deepEqual([...first.results, ...second.results], rows(31, (i) => ({ id: i })));
});
