---
title: NOMOS Current Access and Transitional Workarounds
version: 1.0.0
updated: 2026-12-19
status: active
doc_type: procedure
domain: nomos-operations
authority: canonical
source_of_truth: true
rag:
  index: true
---

# NOMOS Current Access and Transitional Workarounds

## Objective

Give a brand-new agent enough operational information to reach NOMOS **today**, use Taiga through the governed path, and distinguish proven capability from temporary workaround or unfinished automation.

This document describes the current dogfood access path. It must evolve whenever a workaround disappears or a new end-to-end capability becomes proven.

## Current operating model

Taiga is the operational backend and remains authoritative for live work state and ordering. NOMOS is the governance layer. Agents should operate governed work through NOMOS rather than treating direct Taiga mutation as the normal workflow path.

A fresh ChatGPT session may not expose the NOMOS MCP as a first-class tool namespace. **That does not mean NOMOS is inaccessible.** In the current environment, ChatGPT reaches the NOMOS development environment through the REACH project and invokes NOMOS's HTTP MCP from there.

## Current ChatGPT access path

1. Use the REACH connection/project that exposes the NOMOS development checkout.
2. Work from the NOMOS repository checkout when repository/source inspection is needed.
3. The private runtime environment is outside the repository in `nomos-private/.env`.
4. Source that file **without printing it**. It provides the current MCP endpoint and the GPT agent token through `NOMOS_MCP_URL` and `NOMOS_MCP_TOKEN_GPT`.
5. Invoke the HTTP MCP using the official Model Context Protocol SDK:
   - `@modelcontextprotocol/sdk/client/index.js`
   - `@modelcontextprotocol/sdk/client/streamableHttp.js`
   - `StreamableHTTPClientTransport`
6. Connect to `NOMOS_MCP_URL` with HTTP header `Authorization: Bearer <NOMOS_MCP_TOKEN_GPT>`.
7. List/call NOMOS tools through that MCP session.
8. Remove temporary helper scripts after use. A temporary `.mjs` helper is acceptable for dogfood access; permanent capability belongs in typed TypeScript.

Do **not** copy the endpoint or token value into the KB, chat, tracked source, logs, or command output. The private env file is the source for those values.

## Minimal temporary client pattern

The current runtime pattern is equivalent to:

```javascript
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const client = new Client({ name: "nomos-dogfood", version: "1.0.0" });
const transport = new StreamableHTTPClientTransport(
  new URL(process.env.NOMOS_MCP_URL),
  { requestInit: { headers: { authorization: `Bearer ${process.env.NOMOS_MCP_TOKEN_GPT}` } } },
);
await client.connect(transport);
```

The helper must obtain secrets only from the private environment. Never embed them in source.

## What is proven and usable now

| Capability | Current status | Operational path |
|---|---|---|
| Read live project/workflow/Task context | **Working** | NOMOS MCP read tools |
| Read allowed transitions and required artifacts | **Working** | `nomos_get_transitions` |
| Govern Task/Story status changes | **Working** | `nomos_execute_transition` |
| Create/save/activate WorkflowVersion drafts | **Working** | NOMOS workflow tools |
| Read/save actor policy | **Working** | NOMOS actor tools |
| Direct Taiga Connector operations | **Working with admission boundary** | Connector tools; governed properties must not bypass NOMOS |
| HTTP MCP authentication per agent | **Working** | Bearer agent token |
| ChatGPT first-class NOMOS tool namespace | **Not currently assumed** | Use REACH + temporary MCP client |
| Wake-up/autonomous ChatGPT continuation | **Not yet treated as proven E2E** | Explicit polling/live reread |
| Taiga webhook reception/persistence | **Working for observed deliveries** | `POST /taiga-webhook` |
| Webhook reception as proof of autonomous orchestration | **Not proven by reception alone** | Re-read live state; do not infer wake-up |
| OAuth MCP authorization | **Future/not current** | Agent token remains current mechanism |

## How to operate Taiga today

### Governed Task/Story status

Do not move a governed Task/Story status directly with a Taiga tool. Read the live NOMOS context and execute the transition through `nomos_execute_transition`. NOMOS evaluates the active WorkflowVersion and applies the Connector write when allowed.

### Non-governed Taiga operations

Direct Connector tools remain useful for supported administrative/read operations and properties outside active governance. Admission must deny a direct operation when its declared mutations intersect the active workflow's governed properties.

### External/manual Taiga changes

A person with direct Taiga access can still change external state. Taiga remains authoritative for the resulting operational state. That does **not** mean the manual change satisfied a NOMOS transition contract or produced its required artifact/effects. Re-read live state before the next decision.

## Current workarounds and why they exist

### ChatGPT does not see NOMOS directly

**Workaround:** REACH into the NOMOS environment, source the private runtime configuration silently, and use a temporary Streamable HTTP MCP client.

**Retirement condition:** ChatGPT can invoke the deployed NOMOS MCP directly through an approved first-class connection/tunnel path with the same per-agent identity and governance.

### Autonomous wake-up is not yet a trusted execution source

**Workaround:** explicitly poll/read notifications or live Task context. Treat notification payloads only as pointers and always re-read authoritative context before acting.

**Retirement condition:** notification delivery, wake-up, authoritative reread, execution, settlement, and recovery are proven end-to-end.

## Failure handling

- Missing direct NOMOS namespace is **not** proof that NOMOS cannot be used; check this access path.
- A 401 from `/mcp` means authentication failed; do not print the token while diagnosing.
- A DENY from NOMOS is a governance result, not a reason to mutate Taiga directly.
- An UNCERTAIN transition must not be blindly repeated; reconcile/read back first.
- If the live runtime disagrees with this document, inspect code/runtime and update this document after verifying the new behavior.

## Maintenance rule

Whenever dogfood reveals "the agent did not know how to do X", decide whether X is durable operational knowledge. If yes, update the appropriate KB document in the same work cycle. Keep this document focused on **current access, current limitations, and temporary workarounds**; move stable conceptual rules into their canonical domain documents.

## Source traceability

- `packages/server/src/http.ts` — HTTP MCP transport and authentication boundary.
- `packages/server/src/tools.ts` — NOMOS MCP tool surface.
- `docs/architecture.md` — architectural authority, including per-agent MCP identity and Connector governance.
- `tests/staging/mcp.ts` and server MCP tests — executable Streamable HTTP client examples.
