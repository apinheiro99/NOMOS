import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { ARTIFACT_TEMPLATES, DEFAULT_WORKFLOW, TEMPLATE_CATALOG, LATEST_ARTIFACT_TEMPLATES, latestVersions, readTemplates } from "../src/index.ts";

const section = (name: string) => `**${name}**\n<!-- NOMOS:REQUIREMENT: required -->\nSay it.\n`;
const file = (type: string, id: string, body = section("One")) => `---\ntype: ${type}\nid: ${id}\nname: N\nversion: 1.0.0\n---\n<!-- NOMOS:CONTRACT:BEGIN -->\n${body}<!-- NOMOS:CONTRACT:END -->\n`;
const seeds = {
  "card.md": file("description", "card"),
  "default-project-v1.0.0.json": "{}",
  "default-workflow-v1.0.0.json": JSON.stringify({ artifacts: [{ id: "a", version: "1.0.0" }], cardContract: { id: "card", version: "1.0.0" } }),
};
const read = (extra: Record<string, string>) => readTemplates({ ...seeds, "a.md": file("artifact", "a"), ...extra });

test("seeds take their sections from the files, with LF or CRLF, and operational messages stay out", () => {
  const got = read({ "crlf.md": file("artifact", "b").replaceAll("\n", "\r\n"), "commit.md": "---\ntype: commit\n---\n" });
  assert.deepEqual(got.catalog.map((t) => t.id), ["a", "card", "b"]);
  assert.deepEqual(got.workflow, { artifacts: [{ id: "a", version: "1.0.0", sections: ["One"], fieldRules: { One: { requirement: "required", instructions: "Say it." } } }], cardSections: ["One"] });
});

test("each section carries the exact guidance and requirement of the contract, so a changed rule is a different model", () => {
  const body = (text: string) => `**One**\n<!-- NOMOS:REQUIREMENT: required -->\n${text}\n\n**Two**\n<!-- NOMOS:REQUIREMENT: optional -->\n- first\n\n- second\n\n`;
  const rules = (text: string, eol = "\n") => (read({ "a.md": `${file("artifact", "a", body(text))}After the contract.\n`.replaceAll("\n", eol) }).workflow as { artifacts: { fieldRules: unknown }[] }).artifacts[0].fieldRules;
  const expected = { One: { requirement: "required", instructions: "Say A." }, Two: { requirement: "optional", instructions: "- first\n\n- second" } };
  assert.deepEqual(rules("Say A."), expected);
  assert.deepEqual(rules("Say A.", "\r\n"), expected);
  assert.deepEqual(rules("Say B."), { ...expected, One: { requirement: "required", instructions: "Say B." } });
});

test("a bad or missing file fails and is named", () => {
  const bad: [string, RegExp][] = [
    ["no frontmatter here", /x\.md: no frontmatter/],
    [file("other", "x"), /unknown type/],
    [file("artifact", "x").replace("<!-- NOMOS:CONTRACT:END -->", ""), /expected one <!-- NOMOS:CONTRACT:END/],
    [file("artifact", "x", section("One") + section("one")), /repeated/],
    [file("artifact", "x", "**One**\nSay it.\n"), /no requirement/],
    [file("artifact", "x", "**One**\n<!-- NOMOS:REQUIREMENT: required -->\n"), /no guidance/],
    [file("artifact", "a"), /defined twice/],
    [file("artifact", "x").replace("id: x", "id: x\nid: y"), /metadata id is repeated/],
    [file("artifact", "x").replace("id: x", "id: x\nbroken"), /malformed metadata line/],
    [file("artifact", "x").replace("name: N", "name:   "), /malformed metadata line/],
    [`${file("artifact", "x")}---\n`, /second frontmatter delimiter/],
    [file("artifact", "x") + "<!-- NOMOS:CONTRACT:BEGIN -->\n", /expected one <!-- NOMOS:CONTRACT:BEGIN/],
    [file("artifact", "x") + "<!-- NOMOS:CONTRACT:END -->\n", /expected one <!-- NOMOS:CONTRACT:END/],
    [file("artifact", "x").replace("type:", "<!-- NOMOS:CONTRACT:BEGIN -->\ntype:"), /malformed metadata line/],
    [file("artifact", "x", "**One**\n<!-- NOMOS:REQUIREMENT: required -->\n<!-- NOMOS:REQUIREMENT: required -->\n"), /more than one requirement/],
    [file("artifact", "x", section("   ")), /has no name/],
    [file("artifact", "x", "**One**\n<!-- NOMOS:REQUIREMENT: required -->\n   \n"), /no guidance/],
    [file("artifact", "x", section("One two") + section(" one  TWO ")), /repeated/],
  ];
  for (const [text, message] of bad) assert.throws(() => read({ "x.md": text }), message);
  assert.throws(() => readTemplates(seeds), /artifact a@1.0.0 is missing/);
  assert.throws(() => readTemplates({}), /defaults\/default-workflow-v1.0.0.json is missing/);
  assert.throws(() => read({ "default-project-v1.0.0.json": "{" }), /defaults\/default-project-v1.0.0.json: /);
});

test("the shipped catalog is complete and the default workflow is built from it", () => {
  assert.equal(TEMPLATE_CATALOG.filter((t) => t.type === "description").length, 3); // task-description 1.0.0 stays: a version never changes
  for (const a of DEFAULT_WORKFLOW.artifacts) assert.deepEqual(a.sections, ARTIFACT_TEMPLATES.find((t) => t.id === a.id && t.version === a.version)?.sections);
  for (const a of DEFAULT_WORKFLOW.artifacts) assert.deepEqual(Object.keys(a.fieldRules ?? {}), a.sections);
});

test("bootstrap JSON lives in defaults/ and templates/ holds only Markdown", () => {
  const root = path.resolve(import.meta.dirname, "../../..");
  const json = (dir: string) => readdirSync(path.join(root, dir)).filter((f) => f.endsWith(".json")).sort();
  assert.deepEqual(json("defaults"), ["default-project-v1.0.0.json", "default-workflow-v1.0.0.json"]);
  assert.deepEqual(json("templates"), []);
  assert.equal(existsSync(path.join(root, "templates/default-project-v1.0.0.json")), false);
});

test("the latest version of each template is the greatest by number, never by file name or order", () => {
  const of = (...list: [string, string][]) => latestVersions(list.map(([id, version]) => ({ id, version }))).map((t) => `${t.id}@${t.version}`);
  assert.deepEqual(of(["a", "2.0.0"], ["a", "1.4.2"]), ["a@2.0.0"]);
  assert.deepEqual(of(["a", "1.4.2"], ["a", "2.0.0"]), ["a@2.0.0"]);
  assert.deepEqual(of(["a", "1.9.0"], ["a", "1.10.0"], ["b", "1.0.9"], ["b", "1.0.10"]), ["a@1.10.0", "b@1.0.10"]);
});

test("a version that cannot be ordered is refused when the file is read", () => {
  for (const version of ["1.0", "v1.0.0", "1.0.0-rc.1", "latest"]) assert.throws(() => read({ "x.md": file("artifact", "x").replace("version: 1.0.0", `version: ${version}`) }), /x\.md: version .* is not MAJOR\.MINOR\.PATCH/);
});

test("the selector offers one version of each shipped artifact template, the newest", () => {
  const ids = LATEST_ARTIFACT_TEMPLATES.map((t) => t.id);
  assert.deepEqual([...ids].sort(), [...new Set(ARTIFACT_TEMPLATES.map((t) => t.id))].sort());
  assert.equal(LATEST_ARTIFACT_TEMPLATES.find((t) => t.id === "implementation-blueprint")?.version, "1.4.2");
  assert.equal(LATEST_ARTIFACT_TEMPLATES.find((t) => t.id === "execution-handoff")?.version, "1.2.0");
});
