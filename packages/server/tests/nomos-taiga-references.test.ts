import assert from "node:assert/strict";
import test from "node:test";
import { canonicalizeText, projectResolver, RefError } from "../dist/connectors/taiga/references.js";

const U = (n) => `0190aaaa-0000-7000-8000-${String(n).padStart(12, "0")}`;

const uuidOf = async (kind, ref) => {
  if (ref === 404) throw new RefError([`${kind} #404 does not exist`]);
  return U(ref);
};

test("canonical references preserve the existing UUID/ref contract", async () => {
  assert.equal(await canonicalizeText("Task #874 and Story #876", uuidOf), `Task ${U(874)} (#874) and Story ${U(876)} (#876)`);
  const canonical = `Task ${U(874)} (#874)`;
  assert.equal(await canonicalizeText(canonical, uuidOf), canonical);
  await assert.rejects(canonicalizeText(`Task ${U(1)} (#874)`, uuidOf), /has UUID/);
  assert.equal(await canonicalizeText("Task 0000000874 (#874)", uuidOf), "Task 0000000874 (#874)"); // display suffix is never parsed as canonical identity
});

test("code spans are not interpreted as entity references", async () => {
  assert.equal(await canonicalizeText("`Task #874` then Task #874", uuidOf), `\`Task #874\` then Task ${U(874)} (#874)`);
});

test("project resolver remains scoped to project and UUID custom attribute", async () => {
  const calls = [];
  const client = {
    async getAll(path, params) { return this.get(path, params); },
    async get(path, params = {}) {
      calls.push([path, params]);
      if (path === "/tasks/by_ref") return { id: 1874, project: 49 };
      if (path === "/task-custom-attributes") return [{ id: 7, name: "UUID" }];
      if (path === "/tasks/custom-attributes-values/1874") return { attributes_values: { 7: U(874) } };
      throw new Error(`unexpected ${path}`);
    },
  };
  assert.equal(await projectResolver(client, 49)("task", 874), U(874));
  assert.ok(calls.some(([path, params]) => path === "/tasks/by_ref" && params.project === 49));
});
