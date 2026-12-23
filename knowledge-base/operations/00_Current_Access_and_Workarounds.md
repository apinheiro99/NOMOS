---
title: NOMOS Current Capability and Access Status
version: 1.2.0
updated: 2026-12-23
status: active
doc_type: procedure
domain: nomos-operations
authority: canonical
source_of_truth: true
rag:
  index: true
---

# NOMOS Current Capability and Access Status

## Purpose

Give a new agent a verified starting point for what can be used now, what remains incomplete, and how to reach the live NOMOS runtime without relying on chat history.

This is a point-in-time operational guide. Code/tests/runtime and live NOMOS/Taiga state override stale prose.

## Current access path

ChatGPT currently reaches NOMOS through the REACH project and the repository checkout. Runtime connection values live outside the public repository in `nomos-private/.env`. Source that file without printing it and use the official MCP SDK with `NOMOS_MCP_URL` and the GPT bearer token. Never copy endpoint/token values into tracked source, documentation, logs, or chat.

A missing first-class NOMOS namespace in a ChatGPT session does not mean NOMOS is unavailable; use the REACH + Streamable HTTP MCP path.

## Verified usable now

| Capability | Status | Use |
|---|---|---|
| Governed NOMOS projects backed by Taiga | **Usable** | `nomos_list_projects`, `nomos_get_project` |
| Active immutable WorkflowVersion | **Usable** | `nomos_get_workflow`; read the active version, not merely the newest draft |
| Transition simulation/eligibility | **Usable** | `nomos_simulate_transition`, `nomos_get_transitions` |
| Governed Task/Story moves with typed artifacts | **Usable** | `nomos_execute_transition` |
| Task context recovery | **Usable** | `nomos_get_task_context` |
| Live next-work selection/WIP | **Usable** | `nomos_next_work_item` |
| Project actor policy/defaults | **Usable** | `nomos_list_actors`, `nomos_save_actors` |
| Workflow draft/save/activate/rename | **Usable** | workflow MCP tools and UI |
| Card description contracts | **Usable** | `nomos_get_card_contract`; enforced on supported creation paths |
| Taiga Connector administrative/read operations | **Usable with admission boundary** | direct Connector tools only where active governance does not own the property |
| Audit/journal and uncertain-outcome model | **Implemented and tested** | inspect runtime/audit; never blindly retry `UNCERTAIN` |
| Persistent notification pointers + read ACK | **Usable** | `nomos_get_notifications`, `nomos_read_notifications` |
| Notifier token create/revoke | **Usable** | UI/API; token shown once |
| Chrome and Claude wake clients | **Implemented; partial operational proof** | wake transport only; always re-read authoritative state |
| Claude Code `/nomos` mod | **Implemented and tested; wake from production not yet observed** | one chat per project; installed from the UI, see below |
| Taiga webhook reception/persistence | **Implemented and observed** | observational input, not workflow authority |
| UI for projects/workflow/actors/audit/templates/connectors/config | **Usable** | browser UI backed by the same server contracts |

## Known incomplete or currently unsafe to assume

- Notifications configuration is not fully project-scoped; settings and wake history are currently global in server/UI paths.
- Wake message editors are hardcoded to Claude/GPT rather than derived from project agents.
- Wake metadata can degrade to generic fallback text when old/incomplete notification rows lack project/title/state/actor metadata.
- Re-notification timing is fixed in the notifier; operator configuration is not implemented yet.
- Live/recent wake-client presence is not implemented as a complete project-scoped operator view.
- There is no complete operator Inbox UI for inspecting/managing pending pointers.
- Permanent staging E2E does not yet prove every delivered capability. Wake/notifications, webhook/recovery and other external paths require explicit proof before being called end-to-end complete.
- Pills appears in navigation as a future/soon surface; do not treat it as a completed product page.

These gaps are live work in Taiga. Do not create parallel Markdown TODO lists for them.

## Operating Taiga

Use [[05_Taiga_Dogfood_Workflow|Taiga dogfood workflow]] for the current project procedure. The critical rule is: **Taiga is live operational truth; NOMOS governs allowed operations through the active workflow.** Read both immediately before acting.

Direct Taiga mutation is appropriate only for supported non-governed administrative properties. A NOMOS `DENY` is never permission to bypass governance with a lower-level Taiga status/owner mutation.

## Wake and notifications

A wake is only a prompt to look. It is not an execution instruction and may repeat. On wake:

1. read pending NOMOS notifications for the actor/project;
2. read the live Task context and allowed transitions;
3. inspect Taiga/source evidence as required;
4. act only on current authoritative state;
5. mark consumed notification pointers read.

Until the Story #141 family of notification/wake gaps is implemented and independently proven, treat the current wake transport as useful dogfood rather than production-complete orchestration.

## Claude Code: `/nomos`

1. In the UI, open Notifications, press **Install in Claude Code** and choose the agent. Paste the command in a terminal (Linux or macOS). A new token replaces the agent's previous one.
2. In a chat, `/nomos` lists the projects and `/nomos <project>` connects that chat. Use one chat per project; `/nomos off` disconnects. The line under the prompt reads `● Wake-up on: <project>` (green) or `off` (red: NOMOS does not answer or refuses the token), checked every 30 s. The Chrome extension shows the same on its icon and popup (version 1.1.0; download it again to get it). The mod updates itself: at chat start and every 10 minutes it compares `~/.nomos-plugin` with `/claude-plugin.zip` (same token), rewrites what changed and asks for `/reload-plugins`. The extension does the same from `/chrome-extension.zip` (admin networks) after one **Choose extension folder** in its popup, and reloads itself.
3. The connection lives in the chat's memory: connect again in a new session.
4. Do not run the local runner (`packages/client/dist/cli.js`) for the same chat, or it is woken twice.

## Failure handling

- `401` from MCP: authentication failed; diagnose without printing the token.
- `DENY`: governance rejected the operation; inspect reasons/allowed destinations.
- `UNCERTAIN`: reconcile/read back; never repeat blindly.
- Connector/runtime disagreement with this KB: trust verified runtime/code, then update the KB.

## Documentation boundaries

- `docs/architecture.md`: durable architecture and invariants.
- `docs/engineering.md`: durable engineering/test standard.
- `knowledge-base/`: NOMOS operating procedures and reusable operational knowledge.
- Taiga/NOMOS: live backlog, state, order, assignment and work evidence.
- GitLab MCP Knowledge Base: GitLab CI/CD, runner, build/release/deploy procedures.
- Temporary investigation material: temporary workspace only; never permanent `docs/` clutter.
