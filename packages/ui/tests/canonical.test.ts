import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";

const SRC = path.join(import.meta.dirname, "../src");
const screens = readdirSync(SRC, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".tsx") && !f.startsWith("components/"));
const using = (pattern: RegExp) => screens.filter((f) => pattern.test(readFileSync(path.join(SRC, f), "utf8")));

test("dialogs, palette tools and the held rule are written once, in components", () => {
  assert.deepEqual(using(/<dialog\b/), []);
  assert.deepEqual(using(/className=(\{`|")(tool|held|pill-card)\b/), []);
});

test("confirmations use the one ConfirmDialog", () => {
  assert.deepEqual(using(/<Button autoFocus/), []);
});
