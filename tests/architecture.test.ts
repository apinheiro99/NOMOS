// Fitness functions: the dependency direction of packages/ is a rule, not a convention.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

const PACKAGES = path.resolve(import.meta.dirname, "../packages");
const SOURCE = /\.tsx?$/;
const IMPORT = /(?:\bfrom\s*|(?<!["'])\bimport\s*\(?\s*)["']([^"']+)["']/g;

type Import = { file: string; target: string };

export function importsOf(file: string, text: string): Import[] {
  return [...text.matchAll(IMPORT)].map((m) => ({ file, target: m[1] }));
}

function sources(pkg: string) {
  const root = path.join(PACKAGES, pkg, "src");
  return readdirSync(root, { recursive: true, encoding: "utf8" })
    .filter((f) => SOURCE.test(f))
    .map((f) => path.join(root, f));
}

const packages = readdirSync(PACKAGES);
const files = packages.flatMap(sources);
const imports = files.flatMap((f) => importsOf(path.relative(PACKAGES, f), readFileSync(f, "utf8")));
const inside = (prefix: string) => imports.filter((i) => i.file.startsWith(prefix));
const violations = (list: Import[], bad: (target: string) => boolean) => list.filter((i) => bad(i.target)).map((i) => `${i.file} -> ${i.target}`);
const resolved = (i: Import) => (i.target.startsWith(".") ? path.join(path.dirname(i.file), i.target) : i.target);

test("the import scanner sees static, side-effect and dynamic imports", () => {
  assert.deepEqual(importsOf("x", 'import a from "a"; import "b"; await import("c"); export * from "./d"').map((i) => i.target), ["a", "b", "c", "./d"]);
});

test("packages only depend on shared, and only by its name", () => {
  const allowed: Record<string, string[]> = { shared: [], server: ["@nomos/shared"], ui: ["@nomos/shared"], notifier: ["@nomos/shared"], client: ["@nomos/notifier"] };
  for (const pkg of packages) {
    assert.ok(allowed[pkg], `unknown package ${pkg}`);
    assert.deepEqual(violations(inside(`${pkg}/`), (t) => t.startsWith("@nomos/") && !allowed[pkg].includes(t)), []);
    assert.deepEqual(inside(`${pkg}/`).map(resolved).filter((t) => t.startsWith("..")), []);
    const escaped = inside(`${pkg}/`).filter((i) => i.target.startsWith(".") && !resolved(i).startsWith(`${pkg}/`));
    assert.deepEqual(escaped, []);
  }
});

test("the notifier runs in a browser: no node modules, and only types from shared", () => {
  assert.deepEqual(violations(inside("notifier/"), (t) => t.startsWith("node:")), []);
  const runtime = files.filter((f) => f.includes("/notifier/")).filter((f) => /^import(?! type)[^;]*"@nomos\/shared"/m.test(readFileSync(f, "utf8")));
  assert.deepEqual(runtime, []);
});

test("shared depends on zod only", () => {
  assert.deepEqual(violations(inside("shared/"), (t) => !t.startsWith(".") && t !== "zod"), []);
});

test("the server engine knows nothing about PostgreSQL, HTTP, MCP or Connectors", () => {
  const bad = inside("server/src/engine/").filter((i) => /^(pg|node:https?|@modelcontextprotocol\/)/.test(i.target) || /server\/src\/(db|http|mcp|connectors)/.test(resolved(i)));
  assert.deepEqual(bad, []);
});

test("the canvas library stays inside canvas/", () => {
  assert.deepEqual(violations(imports.filter((i) => !i.file.startsWith("ui/src/workflow/canvas/")), (t) => t.startsWith("@xyflow/")), []);
});

test("colors live in theme.css only", () => {
  const root = path.join(PACKAGES, "ui/src");
  const literal = /#[0-9a-f]{3,8}\b(?=[;,\s"'])|\b(rgba?|hsla?|oklch)\(/i;
  const offenders = readdirSync(root, { recursive: true, encoding: "utf8" })
    .filter((f) => /\.(css|tsx?)$/.test(f) && f !== "theme.css")
    .flatMap((f) => readFileSync(path.join(root, f), "utf8").split("\n").flatMap((line, i) => (literal.test(line) ? [`${f}:${i + 1}`] : [])));
  assert.deepEqual(offenders, []);
});

test("no import cycles", () => {
  const known = new Set(files.map((f) => path.relative(PACKAGES, f)));
  const graph = new Map<string, string[]>([...known].map((f) => [f, []]));
  for (const i of imports) {
    if (!i.target.startsWith(".")) continue;
    const base = resolved(i).replace(/\.(js|tsx?)$/, "");
    const hit = [`${base}.ts`, `${base}.tsx`, `${base}/index.ts`].find((c) => known.has(c));
    if (hit) graph.get(i.file)!.push(hit);
  }
  const done = new Set<string>();
  const visit = (f: string, trail: string[]) => {
    if (trail.includes(f)) assert.fail(`import cycle: ${[...trail.slice(trail.indexOf(f)), f].join(" -> ")}`);
    if (done.has(f)) return;
    for (const next of graph.get(f) ?? []) visit(next, [...trail, f]);
    done.add(f);
  };
  for (const f of known) visit(f, []);
});
