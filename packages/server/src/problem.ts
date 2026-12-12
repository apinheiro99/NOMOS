/** A refusal with a stable code. The API answers it as application/problem+json and MCP as a tool error. `message` says what happened and how to solve it. */
export class Problem extends Error {
  constructor(public readonly status: number, public readonly code: string, public readonly title: string, detail: string) {
    super(detail);
    this.name = "Problem";
  }
}
