// Turns templates/, the only authored source, into a module of @nomos/shared. It refuses a bad or missing file, so the build fails and says which.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { readTemplates } from "../packages/shared/src/template-files.ts";

const root = path.resolve(import.meta.dirname, "..");
const dir = path.join(root, "templates");
const files = Object.fromEntries(readdirSync(dir).filter((f) => /\.(md|json)$/.test(f)).sort().map((f) => [f, readFileSync(path.join(dir, f), "utf8")]));
readTemplates(files);
writeFileSync(path.join(root, "packages/shared/src/templates.gen.ts"), `// Written by scripts/generate-templates.ts from templates/. Do not edit.\nexport const TEMPLATE_FILES: Record<string, string> = ${JSON.stringify(files, null, 2)};\n`);
