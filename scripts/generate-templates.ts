// Turns templates/ (Markdown contracts) and defaults/ (bootstrap JSON), the only authored sources, into a module of @nomos/shared. It refuses a bad or missing file, so the build fails and says which.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { readTemplates } from "../packages/shared/src/template-files.ts";

const root = path.resolve(import.meta.dirname, "..");
const read = (dir: string, ext: string) => readdirSync(path.join(root, dir)).filter((f) => f.endsWith(ext)).map((f): [string, string] => [f, readFileSync(path.join(root, dir, f), "utf8")]);
const defaults = ["default-project-v1.0.0.json", "default-workflow-v1.0.0.json"].map((f): [string, string] => [f, readFileSync(path.join(root, "defaults", f), "utf8")]);
const files = Object.fromEntries([...read("templates", ".md"), ...defaults].sort(([a], [b]) => a.localeCompare(b)));
readTemplates(files);
writeFileSync(path.join(root, "packages/shared/src/templates.gen.ts"), `// Written by scripts/generate-templates.ts from templates/ and defaults/. Do not edit.\nexport const TEMPLATE_FILES: Record<string, string> = ${JSON.stringify(files, null, 2)};\n`);
