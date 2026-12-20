import assert from "node:assert/strict";
import test from "node:test";
import { TaigaClient } from "../dist/connectors/taiga/client.js";
import { memoryTaiga, type Row } from "./support/taiga.ts";

/** What NOMOS counts on from Taiga, asked of the fake and, when one is given, of a disposable Taiga: a fake that stops behaving so hides a bug. */
type Client = {
  get(path: string, params?: object): Promise<unknown>; getAll(path: string, params?: object): Promise<unknown>;
  post(path: string, body: object): Promise<unknown>; patch(path: string, body: object): Promise<unknown>; delete(path: string): Promise<unknown>;
};

const url = process.env.TAIGA_CONTRACT_URL;
const targets: [string, () => Client][] = [["fake", () => memoryTaiga().client as unknown as Client]];
if (url) targets.push(["disposable Taiga", () => new TaigaClient({ url, username: process.env.TAIGA_CONTRACT_USERNAME!, password: process.env.TAIGA_CONTRACT_PASSWORD! }) as unknown as Client]);

for (const [name, open] of targets) {
  test(`${name}: keeps what is written, pages lists at 30, refuses a stale version and forgets what is deleted`, async () => {
    const client = open();
    const project = (await client.post("/projects", { name: `contract-${Date.now()}`, description: "contract test" })) as Row;
    try {
      const statuses = (await client.getAll("/task-statuses", { project: project.id })) as Row[];
      assert.ok(statuses.length > 0, "a project is born with statuses");
      const tasks: Row[] = [];
      for (let i = 1; i <= 31; i++) tasks.push((await client.post("/tasks", { project: project.id, subject: `t${i}`, status: statuses[0].id })) as Row);
      assert.equal(((await client.get("/tasks", { project: project.id })) as Row[]).length, 30);
      assert.equal(((await client.getAll("/tasks", { project: project.id })) as Row[]).length, 31);

      const { id, version } = tasks[0];
      await client.patch(`/tasks/${id}`, { subject: "changed", version });
      assert.equal(((await client.get(`/tasks/${id}`)) as Row & { subject: string }).subject, "changed");
      await assert.rejects(client.patch(`/tasks/${id}`, { subject: "late", version }), { status: 400 });

      await client.delete(`/tasks/${id}`);
      assert.equal(((await client.getAll("/tasks", { project: project.id })) as Row[]).length, 30);
    } finally {
      await client.delete(`/projects/${project.id}`);
    }
  });
}
