import assert from "node:assert/strict";
import test from "node:test";
import { TemplateDraft, TemplateVersion, resolveDraft, sectionRules, seedLibrary } from "../src/index.ts";

const TEXT = "**Goal**\nSay it.\n\n**Proof**\nShow it.\n\n**Notes**\nExplain.\n```\n**Fake**\n```";
const draft = { id: "d", type: "description" as const, name: "D", version: "1.0.0", text: TEXT };
const rule = (requirement: string, instructions: string) => ({ requirement, instructions }) as never;
const rules = { Goal: rule("required", "Say it."), Proof: rule("required_allow_none", "Show it."), Notes: rule("optional", "Explain.\n```\n**Fake**\n```") };

test("#200: explicit requirements survive publish input, for the exact headings of the text only", () => {
  assert.deepEqual(TemplateDraft.parse({ ...draft, fieldRules: rules }).fieldRules, rules);
  assert.deepEqual(resolveDraft(TemplateDraft.parse({ ...draft, fieldRules: rules })).fieldRules, rules);
  for (const bad of [
    { Goal: rules.Goal, Proof: rules.Proof },
    { ...rules, Other: rule("optional", "x") },
    { ...rules, goal: rules.Goal },
    { ...rules, Goal: rule("mandatory", "Say it.") },
    { ...rules, Goal: rule("required", "Something else.") },
    { ...rules, Goal: rule("required", " ") },
  ]) assert.equal(TemplateDraft.safeParse({ ...draft, fieldRules: bad }).success, false, JSON.stringify(bad));
});

test("#200: without rules a draft keeps each requirement by exact name, in any order, and a new name may be None", () => {
  const previous = { fieldRules: rules, agentInstructions: "AUTHOR_ONLY_200" };
  const next = resolveDraft({ ...draft, text: "**Notes**\nExplain.\n\n**Aim**\nSay it.\n\n**Proof**" }, previous);
  assert.deepEqual(next.fieldRules, { Notes: rule("optional", "Explain."), Aim: rule("required_allow_none", "Say it."), Proof: rule("required_allow_none", "Write Proof.") });
});

test("#200: Execution Type of a description is always required", () => {
  const typed = { ...draft, text: "**Execution Type**\nOne value." };
  assert.equal(resolveDraft(typed).fieldRules["Execution Type"].requirement, "required");
  assert.equal(TemplateDraft.safeParse({ ...typed, fieldRules: { "Execution Type": rule("optional", "One value.") } }).success, false);
});

test("#200: agent instructions are inherited when left out, and null and empty are different answers", () => {
  const previous = { fieldRules: {}, agentInstructions: "AUTHOR_ONLY_200" };
  assert.equal(resolveDraft(draft, previous).agentInstructions, "AUTHOR_ONLY_200");
  assert.equal(resolveDraft({ ...draft, agentInstructions: "" }, previous).agentInstructions, "");
  assert.equal(resolveDraft({ ...draft, agentInstructions: null }, previous).agentInstructions, null);
  assert.equal(resolveDraft(draft).agentInstructions, null);
  assert.equal(TemplateDraft.safeParse({ ...draft, agentInstructions: "x".repeat(50_000) }).success, true);
  assert.equal(TemplateDraft.safeParse({ ...draft, agentInstructions: "x".repeat(50_001) }).success, false);
  assert.equal(TemplateVersion.safeParse({ ...draft, fieldRules: rules, agentInstructions: null, startsRound: false }).success, true);
});

test("#200: the shipped versions carry the author instructions that were recovered", () => {
  const blueprint = seedLibrary().versions.find((v) => v.id === "implementation-blueprint" && v.version === "1.4.2")!;
  assert.match(blueprint.agentInstructions!, /Mandatory GPT preflight checklist/);
});

test("#200: a rule named like an inherited property is refused, never thrown", () => {
  const one = { ...draft, type: "artifact" as const, text: "**Goal**\nSay it." };
  const goal = rule("required", "Say it.");
  for (const name of ["constructor", "toString", "__proto__"]) {
    const extra = JSON.parse(JSON.stringify({ [`x${name}`]: goal }).replace(`x${name}`, name));
    for (const fieldRules of [extra, { Goal: goal, ...extra }]) {
      assert.doesNotThrow(() => TemplateDraft.safeParse({ ...one, fieldRules }), name);
      assert.equal(TemplateDraft.safeParse({ ...one, fieldRules }).success, false, `${name} with ${Object.keys(fieldRules)}`);
    }
  }
});

test("#200: headings named like inherited properties are headings like any other", () => {
  const text = "**constructor**\nSay it.\n\n**toString**\nShow it.";
  const fieldRules = { constructor: rule("optional", "Say it."), toString: rule("required", "Show it.") };
  assert.deepEqual(TemplateDraft.parse({ ...draft, text, fieldRules }).fieldRules, fieldRules);
  assert.equal(TemplateDraft.safeParse({ ...draft, text: "**__proto__**\nSay it." }).success, false);
});

test("#200: a heading takes the previous requirement only from a rule of its own", () => {
  assert.equal(sectionRules("**constructor**\nSay it.", {}).constructor.requirement, "required_allow_none");
  assert.equal(sectionRules("**constructor**\nSay it.", { constructor: rule("required", "x") }).constructor.requirement, "required");
});
