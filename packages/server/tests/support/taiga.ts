import { taigaProjectSource } from "../../dist/connectors/taiga/projects.js";

const TODO = { id: 11, name: "To Do", is_closed: false };
const DONE = { id: 12, name: "Done", is_closed: true };

/** A Taiga that answers only what the import may read. */
export function fakeTaiga() {
  const state = { down: false, todo: TODO.name };
  const read = async (url: string, params?: Record<string, unknown>) => {
    if (state.down) throw new Error("connection refused");
    if (url === "/users/me") return { id: 7 };
    if (url === "/projects" && params?.member === 7) return [{ id: 1, name: "Website" }, { id: 2, name: "Mobile" }];
    if (url === "/task-statuses") return String(params?.project) === "1" ? [{ ...TODO, name: state.todo }, DONE] : [TODO];
    throw new Error(`unexpected read ${url}`);
  };
  const check = async ({ password }: { password: string }) => {
    if (state.down) throw new Error("connection refused");
    if (password === "wrong") throw Object.assign(new Error("refused"), { status: 401 });
  };
  return { state, source: { ...taigaProjectSource(async () => ({ get: read, getAll: read })), check } };
}
