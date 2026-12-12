import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Problem } from "../problem.js";
import type { Projects } from "./projects.js";

async function answer(work: () => Promise<unknown>) {
  try {
    return { content: [{ type: "text" as const, text: JSON.stringify(await work()) }] };
  } catch (error) {
    if (!(error instanceof Problem)) throw error;
    return { isError: true, content: [{ type: "text" as const, text: JSON.stringify({ code: error.code, detail: error.message }) }] };
  }
}

export function registerProjectsTools(server: McpServer, projects: Projects): void {
  server.tool("nomos_list_projects", "List the projects governed by NOMOS.", {}, () => answer(() => projects.list()));
  server.tool("nomos_get_project", "Get one project governed by NOMOS, with the Connector statuses of its last import.", { project_id: z.string().describe("NOMOS project id") }, ({ project_id }) => answer(() => projects.get(project_id)));
}
