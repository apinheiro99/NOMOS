# NOMOS over MCP

Which capability has which tool, who may call it, how a retry behaves and why something is left out: [`packages/server/mcp-capabilities.json`](../packages/server/mcp-capabilities.json). It is the only list; a test fails when a tool or an HTTP route is not in it. Connector (Taiga) tools are declared in `packages/server/src/connectors/taiga/mutations.ts`.

## Who may call

## Templates

`nomos_list_templates`, `nomos_search_templates` and `nomos_get_template` (any version) read. `nomos_create_template` creates or duplicates; `nomos_preview_template` validates, reconciles the field rules and says the next number without writing; `nomos_revise_template` publishes that as one version; rename, starts-a-round, card types and delete have their own tools. NOMOS gives the id and calculates the number from the kind of change; as on the screen, a `version` above the newest may be chosen by hand instead. The caller always sends `base_version`, so an edit of an older version is refused. `nomos_set_draft_template` adds, repoints or removes a template in a workflow draft and fills in what it says.

The agent is the holder of the token. With the shared token, send `actor`.

- Project read: `read` permission in that project. Project write: `administrator` of that project. A move follows the workflow.
- A setting of the whole of NOMOS (templates, retention, default workflow, wake texts): `administrator` in some project.
- Reads of the whole of NOMOS ask for no permission. No answer carries a password or a token.
- Credentials and access (Connector login, agents, their tokens and logins) are never changed over MCP.

## Errors

A refusal is a tool result with `isError: true` and `{code, detail, revision}`. Arguments that do not match the input schema are refused before anything runs.

## Unfinished capabilities

There is none today, so there is no "not ready" tool. The first capability that is announced and not built gets one, answering `capability-not-ready` without writing.

## Reading the list

Each entry has an id, the source that does the work, its disposition and, for a tool, the arguments, what is answered, who may call, how a retry behaves (`idempotency`) and a test that calls it. `route` entries without a tool, and the entries for what is served outside `/api/v1`, are exclusions with their reason.
