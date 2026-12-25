// Turns the seed of the template library (the one list in the migration) and defaults/ (bootstrap JSON) into a module of @nomos/shared. It refuses a bad or missing file, so the build fails and says which.
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { readTemplates } from "../packages/shared/src/template-files.ts";

const root = path.resolve(import.meta.dirname, "..");
const migration = readFileSync(path.join(root, "packages/server/migrations/0022_templates_one_source.sql"), "utf8");
const seed = migration.split("$seed$")[1];
const recovered = readFileSync(path.join(root, "packages/server/migrations/0027_templates_agent_instructions.sql"), "utf8").split("$recovery$")[1];
const files = Object.fromEntries([["library.json", seed], ["recovered.json", recovered], ...["default-project-v1.0.0.json", "default-workflow-v1.0.0.json"].map((f) => [f, readFileSync(path.join(root, "defaults", f), "utf8")])]);
readTemplates(files);
writeFileSync(path.join(root, "packages/shared/src/templates.gen.ts"), `// Written by scripts/generate-templates.ts from the seed migrations and defaults/. Do not edit.\nexport const TEMPLATE_FILES: Record<string, string> = ${JSON.stringify(files, null, 2)};\n`);
