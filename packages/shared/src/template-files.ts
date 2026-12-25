// The one reader of the shipped library (the JSON list of the seed migration) and of defaults/ (bootstrap JSON). Pure, importing only version.ts: the build runs it to refuse a bad file, and the package
// runs it again on the same text, so the browser never touches a filesystem.

import { compareReleases } from "./version.ts";

export type TemplateFiles = Record<string, string>;
export type Requirement = "required" | "required_allow_none" | "optional";
export type FileTemplate = { type: "artifact" | "description"; id: string; name: string; version: string; sections: string[]; fieldRules: Record<string, { requirement: Requirement; instructions: string }>; agentInstructions?: string | null };

/** One template per id: the greatest version, by number. Versions were checked when the file was read. */
export function latestVersions<T extends { id: string; version: string }>(templates: readonly T[]): T[] {
  const newest = new Map<string, T>();
  for (const t of templates) { const held = newest.get(t.id); if (!held || compareReleases(t.version, held.version) > 0) newest.set(t.id, t); }
  return [...newest.values()];
}

export function readTemplates(files: TemplateFiles) {
  const json = (file: string) => {
    if (!(file in files)) throw new Error(`${file} is missing`);
    try {
      return JSON.parse(files[file]);
    } catch (error) {
      throw new Error(`${file}: ${(error as Error).message}`, { cause: error });
    }
  };
  // The instructions a later migration recovered, for the shipped versions they were written for and no other.
  const recovered = "recovered.json" in files ? (json("recovered.json") as (Pick<FileTemplate, "type" | "id" | "version" | "agentInstructions" | "fieldRules"> & { text: string })[]) : [];
  // As the migration compares them: the same names with the same rules, in any order.
  const same = (a: FileTemplate["fieldRules"], b: FileTemplate["fieldRules"]) => Object.keys(a).length === Object.keys(b).length
    && Object.entries(a).every(([name, rule]) => Object.hasOwn(b, name) && b[name].requirement === rule.requirement && b[name].instructions === rule.instructions);
  const catalog = (json("library.json") as FileTemplate[]).map((t) => {
    const text = t.sections.map((s) => `**${s}**\n${t.fieldRules[s]?.instructions ?? ""}`).join("\n\n");
    const found = recovered.find((r) => r.type === t.type && r.id === t.id && r.version === t.version && r.text === text && same(r.fieldRules, t.fieldRules));
    return found ? { ...t, agentInstructions: found.agentInstructions } : t;
  });
  const find = (type: FileTemplate["type"], id: string, version: string) => {
    const found = catalog.find((t) => t.type === type && t.id === id && t.version === version);
    if (!found) throw new Error(`library.json: the ${type} ${id}@${version} is missing`);
    return found;
  };
  const { artifacts, ...rest } = json("default-workflow-v1.0.0.json");
  const workflow = {
    ...rest,
    artifacts: artifacts.map((a: { id: string; version: string }) => {
      const { sections, fieldRules, agentInstructions } = find("artifact", a.id, a.version);
      return { ...a, templateId: a.id, sections, fieldRules, ...(agentInstructions !== undefined && { agentInstructions }) };
    }),
  };
  return { catalog, project: json("default-project-v1.0.0.json") as unknown, workflow: workflow as unknown };
}
