import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

const html = readFileSync("prototype/index.html", "utf8");
const css = readFileSync("prototype/styles.css", "utf8");
const js = readFileSync("prototype/app.js", "utf8");

test("prototype is an executable HTML contract, not a screenshot", () => {
  assert.match(html, /id="graphStage"/);
  assert.match(html, /id="inspector"/);
  assert.match(html, /id="simulationDrawer"/);
  assert.match(html, /id="fixtureSelect"/);
  assert.match(html, /id="uiStateSelect"/);
  assert.match(html, /Taiga/);
  assert.match(js, /addStateAt/);
  assert.match(js, /renderSimulation/);
  assert.match(js, /applyFixture/);
  assert.match(js, /Fresh read/);
  assert.match(js, /applyUiState/);
  for (const state of ["loading", "empty", "error"]) assert.match(js, new RegExp(`${state}:`));
  assert.match(css, /@media \(max-width: 900px\)/);
});

test("prototype includes both GPT-only and GPT+Claude fixtures", () => {
  assert.match(js, /gpt-claude/);
  assert.match(js, /GPT-only delivery/);
  assert.match(js, /GPT \+ Claude delivery/);
});

test("prototype visually encodes states, guards, effects and connector compatibility", () => {
  for (const term of ["Require Owner", "CI Pass", "Assign Role", "Notify Actor", "Connector compatibility", "status.write"]) {
    assert.ok(html.includes(term), term);
  }
});
