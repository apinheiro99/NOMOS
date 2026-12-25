import assert from "node:assert/strict";
import test from "node:test";
import { descriptionContract, descriptionProblem } from "../src/index.ts";

const TASK = ["Execution Type", "Purpose", "Context", "What to do", "Deliverables", "Acceptance / Evidence", "TDD Strategy", "Do not", "Dependencies", "Documentation", "Execution Notes"];
const STORY = ["Goal", "Context", "Scope", "Acceptance Criteria", "Dependencies"];
const make = (sections: string[], body = (s: string) => `Text of ${s}.`, sep = "\n\n") => sections.map((s) => `**${s}**\n${s === "Execution Type" ? "Implementation" : body(s)}`).join(sep);

test("each kind has its own canonical contract", () => {
  assert.deepEqual(descriptionContract("task"), TASK);
  assert.deepEqual(descriptionContract("story"), STORY);
});

test("a compact description in the contract order passes, with None, LF or CRLF", () => {
  assert.equal(descriptionProblem("task", make(TASK)), null);
  assert.equal(descriptionProblem("story", make(STORY)), null);
  assert.equal(descriptionProblem("story", make(STORY, (s) => (s === "Dependencies" ? "None." : "Text"))), null);
  assert.equal(descriptionProblem("task", make(TASK).replaceAll("\n", "\r\n")), null);
  assert.equal(descriptionProblem("task", make(TASK, (s) => `Line with **bold** text and a **Scope** word.\n- ${s}`)), null);
});

test("kinds are isolated: a Story description is not a Task description and the other way round", () => {
  assert.match(descriptionProblem("task", make(STORY))!, /Purpose/);
  assert.match(descriptionProblem("story", make(TASK))!, /Goal/);
});

test("missing, extra, duplicate, out-of-order and blank sections are named", () => {
  assert.match(descriptionProblem("task", make(TASK.filter((s) => s !== "Context")))!, /missing: Context/);
  assert.match(descriptionProblem("task", make([...TASK, "Extra"]))!, /not in the contract: Extra/);
  assert.match(descriptionProblem("task", make([...TASK.slice(0, 2), "Context", ...TASK.slice(2)]))!, /twice: Context/);
  assert.match(descriptionProblem("task", make([TASK[1], TASK[0], ...TASK.slice(2)]))!, /order/);
  assert.match(descriptionProblem("task", make(TASK, (s) => (s === "Do not" ? "  " : "x")))!, /empty: Do not/);
  assert.match(descriptionProblem("task", `Free text first\n\n${make(TASK)}`)!, /before the first section/);
});

test("an empty description, bare headings and wrong-case headings are not repaired", () => {
  assert.match(descriptionProblem("task", "")!, /required/);
  assert.match(descriptionProblem("task", "   \n")!, /required/);
  assert.match(descriptionProblem("task", make(TASK).replaceAll("**", ""))!, /Purpose/);
  assert.match(descriptionProblem("task", make(TASK).replace("**Purpose**", "**purpose**"))!, /not in the contract: purpose/);
});

test("headings inside fenced code are ignored, and an unclosed fence runs to the end", () => {
  const fenced = (fence: string) => make(TASK, (s) => (s === "Context" ? `${fence}\n**Extra**\n**Purpose**\n${fence}\nafter` : "x"));
  assert.equal(descriptionProblem("task", fenced("```")), null);
  assert.equal(descriptionProblem("task", fenced("~~~")), null);
  const open = make(TASK, (s) => (s === "Execution Notes" ? "```\n**Extra**" : "x"));
  assert.equal(descriptionProblem("task", open), null);
  const hidden = make(TASK.slice(0, 5)) + "\n```\n" + make(TASK.slice(5));
  assert.match(descriptionProblem("task", hidden)!, /missing: TDD Strategy/);
});

const RULES = { sections: ["Goal", "Proof", "Notes"], fieldRules: { Goal: { requirement: "required", instructions: "g" }, Proof: { requirement: "required_allow_none", instructions: "p" }, Notes: { requirement: "optional", instructions: "n" } } } as const;
const body = (parts: Record<string, string>) => Object.entries(parts).map(([s, t]) => `**${s}**\n${t}`).join("\n\n");

test("#200: each requirement of the chosen version is checked", () => {
  const problem = (parts: Record<string, string>) => descriptionProblem("story", body(parts), RULES);
  for (const ok of [{ Goal: "real", Proof: "None" }, { Goal: "real", Proof: "p", Notes: "None" }, { Goal: "real", Proof: "p", Notes: "n" }]) assert.equal(problem(ok), null, JSON.stringify(ok));
  const refused: [Record<string, string>, RegExp][] = [
    [{ Goal: "None", Proof: "p" }, /cannot be None: Goal/], [{ Goal: " nOnE ", Proof: "p" }, /cannot be None: Goal/], [{ Goal: "", Proof: "p" }, /empty: Goal/],
    [{ Goal: "g", Proof: "p", Notes: "" }, /empty: Notes/], [{ Goal: "g" }, /missing: Proof/], [{ Goal: "g", Proof: "p", Other: "o" }, /not in the contract: Other/],
    [{ Proof: "p", Goal: "g" }, /out of order/], [{ Goal: "g", Notes: "n", Proof: "p" }, /out of order/],
  ];
  for (const [parts, why] of refused) assert.match(problem(parts)!, why, JSON.stringify(parts));
  assert.match(descriptionProblem("story", `intro\n${body({ Goal: "g", Proof: "p" })}`, RULES)!, /text before/);
  assert.match(descriptionProblem("story", `${body({ Goal: "g", Proof: "p" })}\n\n${body({ Goal: "g" })}`, RULES)!, /twice: Goal/);
  assert.match(descriptionProblem("story", "**Goal**\ng\n```\n**Proof**\np\n```", RULES)!, /missing: Proof/);
});

test("#200: a Task keeps exactly one Execution Type under rules", () => {
  const contract = { sections: ["Execution Type", "Goal"], fieldRules: { "Execution Type": { requirement: "required", instructions: "e" }, Goal: { requirement: "required", instructions: "g" } } } as const;
  assert.equal(descriptionProblem("task", body({ "Execution Type": "Implementation", Goal: "g" }), contract), null);
  assert.match(descriptionProblem("task", body({ "Execution Type": "None", Goal: "g" }), contract)!, /Execution Type/);
  assert.match(descriptionProblem("task", body({ Goal: "g" }), contract)!, /missing: Execution Type/);
});

test("#200: an empty description is taken only when every section is optional", () => {
  const rule = (requirement: "required" | "required_allow_none" | "optional") => ({ requirement, instructions: "x" });
  const one = { sections: ["Notes"], fieldRules: { Notes: rule("optional") } };
  const two = { sections: ["Notes", "More"], fieldRules: { Notes: rule("optional"), More: rule("optional") } };
  for (const contract of [one, two]) for (const kind of ["task", "story"] as const) for (const text of ["", "   \r\n"]) assert.equal(descriptionProblem(kind, text, contract), null, JSON.stringify(text));
  assert.match(descriptionProblem("story", "**Notes**\n", one)!, /empty: Notes/);
  assert.match(descriptionProblem("story", "free text", one)!, /text before/);
  for (const asked of ["required", "required_allow_none"] as const) assert.match(descriptionProblem("story", "", { sections: ["Notes", "More"], fieldRules: { Notes: rule("optional"), More: rule(asked) } })!, /A description is required/);
  assert.match(descriptionProblem("story", "", { sections: ["Notes"] })!, /A description is required/);
  assert.match(descriptionProblem("task", "", { sections: ["Execution Type", "Notes"], fieldRules: { "Execution Type": rule("required"), Notes: rule("optional") } })!, /A description is required/);
});
