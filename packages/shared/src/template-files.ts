// The one reader of the files in templates/ (Markdown) and defaults/ (bootstrap JSON). Pure and without imports: the build runs it to refuse a bad file, and the package runs it again on the
// same text, so the browser never touches a filesystem. A file name is a label for people: identity is what the frontmatter says.

export type TemplateFiles = Record<string, string>;
export type Requirement = "required" | "required_allow_none" | "optional";
export type FileTemplate = { type: "artifact" | "description"; id: string; name: string; version: string; sections: string[]; fieldRules: Record<string, { requirement: Requirement; instructions: string }> };

const VERSION = /^\d+\.\d+\.\d+$/;
const METADATA = /^([A-Za-z_][\w-]*):[ \t]+(\S.*?)\s*$/;
const HEADING = /^\*\*([^*]+)\*\*$/;
const REQUIREMENT = /^<!-- NOMOS:REQUIREMENT: (required|required_allow_none|optional) -->$/;
/** Messages written by GitGate: they are not contracts of sections. */
const OPERATIONAL = ["commit", "init", "merge"];

function parse(file: string, text: string): FileTemplate | null {
  const fail = (what: string): never => { throw new Error(`templates/${file}: ${what}`); };
  const lines = text.replaceAll("\r\n", "\n").split("\n");
  const close = lines.indexOf("---", 1);
  if (lines[0] !== "---" || close < 0) fail("no frontmatter");
  const meta: Record<string, string> = Object.create(null);
  for (const line of lines.slice(1, close)) {
    const [, key, value] = METADATA.exec(line) ?? fail(`malformed metadata line "${line}"`);
    if (key in meta) fail(`metadata ${key} is repeated`);
    meta[key] = value;
  }
  if (OPERATIONAL.includes(meta.type)) return null;
  if (meta.type !== "artifact" && meta.type !== "description") fail(`unknown type ${meta.type}`);
  for (const key of ["id", "name", "version"]) if (!meta[key]) fail(`no ${key}`);
  if (!VERSION.test(meta.version)) fail(`version ${meta.version} is not MAJOR.MINOR.PATCH`);
  if (lines.indexOf("---", close + 1) >= 0) fail("a second frontmatter delimiter");
  const only = (marker: string) => {
    const at = lines.flatMap((l, i) => (l.trim() === marker ? [i] : []));
    return at.length === 1 && at[0] > close ? at[0] : fail(`expected one ${marker} after the frontmatter`);
  };
  const begin = only("<!-- NOMOS:CONTRACT:BEGIN -->"), end = only("<!-- NOMOS:CONTRACT:END -->");
  if (end < begin) fail("the contract markers are out of order");
  const body = lines.slice(begin + 1, end);
  const starts = body.flatMap((l, i) => (HEADING.test(l) ? [i] : []));
  if (starts.length === 0 || body.slice(0, starts[0]).some((l) => l.trim())) fail("the contract does not start with a section");
  const sections: string[] = [], fieldRules: FileTemplate["fieldRules"] = Object.create(null), seen = new Set<string>();
  starts.forEach((start, n) => {
    const name = HEADING.exec(body[start])![1].trim();
    if (!name) fail("a section has no name");
    const requirement = REQUIREMENT.exec(body[start + 1] ?? "")?.[1] ?? fail(`section ${name} has no requirement`);
    const guidance = body.slice(start + 2, starts[n + 1]);
    if (guidance.some((l) => l.includes("NOMOS:REQUIREMENT"))) fail(`section ${name} has more than one requirement`);
    if (!guidance.some((l) => l.trim())) fail(`section ${name} has no guidance`);
    const key = name.replace(/\s+/g, " ").toLowerCase();
    if (seen.has(key)) fail(`section ${name} is repeated`);
    seen.add(key);
    sections.push(name);
    fieldRules[name] = { requirement: requirement as Requirement, instructions: guidance.join("\n").trim() };
  });
  return { type: meta.type as FileTemplate["type"], id: meta.id, name: meta.name, version: meta.version, sections, fieldRules: { ...fieldRules } };
}

/** One template per id: the greatest version, by number. Versions were checked when the file was read. */
export function latestVersions<T extends { id: string; version: string }>(templates: readonly T[]): T[] {
  const newest = new Map<string, T>();
  const newer = (a: string, b: string) => { const x = a.split(".").map(Number), y = b.split(".").map(Number), i = x.findIndex((n, at) => n !== y[at]); return i >= 0 && x[i] > y[i]; };
  for (const t of templates) { const held = newest.get(t.id); if (!held || newer(t.version, held.version)) newest.set(t.id, t); }
  return [...newest.values()];
}

export function readTemplates(files: TemplateFiles) {
  const seen = new Set<string>();
  const catalog = Object.keys(files).filter((f) => f.endsWith(".md")).sort().flatMap((file) => {
    const found = parse(file, files[file]);
    if (!found) return [];
    const key = `${found.id}@${found.version}`;
    if (seen.has(key)) throw new Error(`templates/${file}: ${key} is defined twice`);
    seen.add(key);
    return [found];
  });
  const find = (type: FileTemplate["type"], id: string, version: string) => {
    const found = catalog.find((t) => t.type === type && t.id === id && t.version === version);
    if (!found) throw new Error(`templates/: the ${type} ${id}@${version} is missing`);
    return found;
  };
  const json = (file: string) => {
    if (!(file in files)) throw new Error(`defaults/${file} is missing`);
    try {
      return JSON.parse(files[file]);
    } catch (error) {
      throw new Error(`defaults/${file}: ${(error as Error).message}`, { cause: error });
    }
  };
  const { cardContract, artifacts, ...rest } = json("default-workflow-v1.0.0.json");
  const workflow = {
    ...rest,
    artifacts: artifacts.map((a: { id: string; version: string }) => {
      const { sections, fieldRules } = find("artifact", a.id, a.version);
      return { ...a, sections, fieldRules };
    }),
    cardSections: find("description", cardContract.id, cardContract.version).sections,
  };
  return { catalog, project: json("default-project-v1.0.0.json") as unknown, workflow: workflow as unknown };
}
