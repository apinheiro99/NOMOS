import assert from "node:assert/strict";
import { test } from "node:test";
import { lineDiff } from "../src/line-diff.ts";

const shown = (before: string, after: string) => lineDiff(before, after).map((l) => `${l.change === "gone" ? "-" : l.change === "new" ? "+" : " "}${l.text}`);

test("#165: lines that changed places are shown", () => {
  assert.deepEqual(shown("alpha\nbeta", "beta\nalpha"), ["-alpha", " beta", "+alpha"]);
});

test("#165: each copy of a repeated line counts", () => {
  assert.deepEqual(shown("same\nsame", "same"), [" same", "-same"]);
  assert.deepEqual(shown("same", "same\nsame"), [" same", "+same"]);
});

test("#165: a replaced line shows the old one and then the new one, where it was", () => {
  assert.deepEqual(shown("a\nb\nz", "a\nc\nz"), [" a", "-b", "+c", " z"]);
});

test("#165: a blank line that comes or goes is a change too", () => {
  assert.deepEqual(shown("a\nb", "a\n\nb"), [" a", "+", " b"]);
});

test("#165: equal texts show no change", () => {
  assert.deepEqual(shown("a\n\na", "a\n\na"), [" a", " ", " a"]);
});
