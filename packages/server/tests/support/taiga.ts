import { taigaProjectSource } from "../../dist/connectors/taiga/projects.js";

const TODO = { id: 11, name: "To Do", is_closed: false };
const DONE = { id: 12, name: "Done", is_closed: true };

/** A Taiga that answers only what the import may read. */
export function fakeTaiga() {
  const memory = memoryTaiga().client;
  const state = { down: false, todo: TODO.name, list: undefined as unknown[] | undefined };
  const read = async (url: string, params?: Record<string, unknown>) => {
    if (state.down) throw new Error("connection refused");
    if (url === "/users/me") return { id: 7 };
    if (url === "/projects" && params?.member === 7) return [{ id: 1, name: "Website" }, { id: 2, name: "Mobile" }];
    if (url === "/userstory-statuses") return memory.get(url, params);
    if (url === "/task-statuses") return String(params?.project) === "1" ? state.list ?? [{ ...TODO, name: state.todo }, DONE] : String(params?.project) === "2" ? [TODO] : memory.get(url, params);
    throw new Error(`unexpected read ${url}`);
  };
  const check = async ({ password }: { password: string }) => {
    if (state.down) throw new Error("connection refused");
    if (password === "wrong") throw Object.assign(new Error("refused"), { status: 401 });
  };
  return { state, source: { ...taigaProjectSource(async () => ({ get: read, getAll: read }) as never), check, create: taigaProjectSource(async () => memory).create } };
}

export type Row = Record<string, unknown> & { id: number; name?: string };

/** A Taiga that remembers what is written. Its new projects are born with other statuses, as the real one does. */
export function memoryTaiga() {
  const tables: Record<string, Row[]> = {};
  const state = { failOn: "", writes: 0 };
  let next = 100;
  const table = (path: string) => (tables[path.split("/")[1]] ??= []);
  const write = (path: string) => { if (state.failOn && path.startsWith(state.failOn)) throw Object.assign(new Error("taiga failed"), { status: 400 }); state.writes++; };
  const getAll = async (path: string, params: Record<string, unknown> = {}): Promise<unknown> => {
    if (path === "/users/me") return { id: 7 };
    const id = path.split("/")[2];
    if (id) return { ...table(path).find((r) => r.id === Number(id)) };
    return table(path).filter((r) => Object.entries(params).every(([k, v]) => k === "member" || String(r[k]) === String(v))).map((r) => ({ ...r }));
  };
  // Taiga answers a list 30 rows a page: only getAll sees them all.
  const get = async (path: string, params?: Record<string, unknown>) => { const data = await getAll(path, params); return Array.isArray(data) ? data.slice(0, 30) : data; };
  const post = async (path: string, body: Record<string, unknown>) => {
    write(path);
    const row = { id: next++, version: 1, ...body, ...(path === "/projects" ? { is_kanban_activated: false, is_epics_activated: false } : {}) } as Row;
    table(path).push(row);
    if (path === "/memberships") (tables.users ??= []).push({ id: next++, project: body.project, username: body.username });
    if (path === "/projects") for (const kind of ["userstory-statuses", "task-statuses", "issue-statuses", "epic-statuses", "issue-types", "priorities", "severities"])
      (tables[kind] ??= []).push(...["New", "Wishlist"].map((name, i) => ({ id: next++, project: row.id, name, color: "#000000", order: i + 1, is_closed: false })));
    return row;
  };
  // Taiga refuses a write made on a version that is no longer the current one.
  const patch = async (path: string, body: { version?: unknown }) => {
    write(path);
    const row = table(path).find((r) => r.id === Number(path.split("/")[2]))!;
    if (body.version !== undefined && row.version !== undefined && body.version !== row.version) throw Object.assign(new Error("taiga refused a stale version"), { status: 400 });
    return Object.assign(row, body, typeof row.version === "number" ? { version: row.version + 1 } : {});
  };
  const remove = async (path: string) => { const rows = table(path); rows.splice(rows.findIndex((r) => r.id === Number(path.split("/")[2])), 1); };
  return { state, tables, client: { get, getAll, post, patch, delete: remove, authenticatedUsername: async () => "robot" } as never };
}
