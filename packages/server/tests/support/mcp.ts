import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type pg from "pg";
import { taigaProjectSource } from "../../dist/connectors/taiga/projects.js";
import { migrate } from "../../dist/db/migrate.js";
import { createNomosServer } from "../../dist/server.js";
import { createUseCases, type UseCases } from "../../dist/use-cases.js";
import { memoryTaiga } from "./taiga.ts";

/** Calls the tools of a NOMOS server as an agent does, and returns the parsed answer. */
export async function mcpCaller(use: UseCases, caller?: string) {
  const client = new Client({ name: "test", version: "1" });
  const [near, far] = InMemoryTransport.createLinkedPair();
  await Promise.all([createNomosServer([], use, caller).connect(far), client.connect(near)]);
  return async (name: string, args: Record<string, unknown> = {}) => JSON.parse(((await client.callTool({ name, arguments: args })).content as { text: string }[])[0].text);
}

/** The same, keeping whether the tool refused. */
export async function caller(use: UseCases, name?: string) {
  const client = new Client({ name: "test", version: "1" });
  const [near, far] = InMemoryTransport.createLinkedPair();
  await Promise.all([createNomosServer([], use, name).connect(far), client.connect(near)]);
  return async (tool: string, args: Record<string, unknown> = {}) => {
    const result = await client.callTool({ name: tool, arguments: args });
    const text = (result.content as { text: string }[])[0].text;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the shape depends on the tool
    let body: any;
    try { body = JSON.parse(text); } catch { body = text; }
    return { body, failed: !!result.isError };
  };
}

/** Two projects. In the first Claude is administrator and GPT only reads; in the second nobody administers. */
export async function setup(pool: pg.Pool) {
  await migrate(pool);
  const { client: taiga } = memoryTaiga();
  const use = createUseCases(pool, taigaProjectSource(async () => taiga));
  const project = async (name: string, claude: string[]) => {
    const { id } = await use.projects.create({ name, start: "template" }, name, "test");
    const { revision, ...directory } = await use.actors.get(id);
    const permissions: Record<string, string[]> = { claude, gpt: ["read"] };
    await use.actors.save(id, { ...directory, actors: directory.actors.map((a) => ({ ...a, permissions: permissions[a.name.toLowerCase()] ?? a.permissions })) }, revision, "test");
    return id;
  };
  return { use, mine: await project("Shop", ["administrator"]), other: await project("Blog", ["read"]) };
}
