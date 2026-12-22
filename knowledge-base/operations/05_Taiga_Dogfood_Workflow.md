---
title: NOMOS Taiga Dogfood Workflow
version: 1.0.0
updated: 2026-12-21
status: active
doc_type: procedure
domain: nomos-operations
authority: canonical
source_of_truth: true
rag:
  index: true
---

# NOMOS Taiga Dogfood Workflow

## Purpose

Describe how the NOMOS project is actually operated in Taiga. This is an operating procedure, not a replacement for live state: always read the active WorkflowVersion and current card before acting.

## Current authority

For the NOMOS project, Taiga holds the live Story/Task state, order and assignee. NOMOS evaluates governed moves against the active immutable workflow and applies allowed changes through the Taiga Connector. The currently verified active version is **15 / release 1.11.0**, with `maxActiveTasks = 3` and `taskSelection = FIRST`.

A newer draft may exist. A draft has no operational authority until explicitly activated. Never infer the active rules from the newest version number.

## Roles in current dogfood

- **Product Owner (Andre):** product/architecture decisions and Human Decision.
- **ChatGPT:** operational administrator. Current permissions: read, execute, administrator. Default creator/assignee policy for Story, Task, Issue and Epic; default executor for Investigation, Documentation and Operation.
- **ClaudeCode:** implementation executor. Current permissions: read and execute; default executor for Implementation Tasks.

Read `nomos_list_actors` before relying on these assignments because actor policy is project-scoped and revisioned.

## Task flow

The active Task states are:

`To Do -> In Progress -> Validation -> Done`

with additional governed routes through `Request`, `Human Decision`, `Cancelled`, and correction/blocker paths.

The normal implementation round is:

1. GPT reads `nomos_get_task_context` and the live card/Taiga state.
2. GPT performs discovery and prepares the complete **Implementation Blueprint 1.1.0**.
3. GPT requests `To Do -> In Progress`. The active workflow requires owner, the Blueprint, and GPT as actor; the effect assigns ClaudeCode.
4. ClaudeCode implements the bounded Task using the Blueprint and TDD plan.
5. ClaudeCode requests `In Progress -> Validation` with **Execution Handoff 1.1.0**; the effect assigns ChatGPT.
6. GPT independently validates implementation, contracts, tests, regressions, runtime evidence and integration evidence.
7. If accepted, GPT requests `Validation -> Done` with **Validation Approval 1.0.0**.
8. If material correction is required, GPT requests `Validation -> In Progress` with **Correction Blueprint 1.0.0**; ClaudeCode receives the Task again.

Do not bypass a denied governed move with direct Taiga status mutation.

## Request and Human Decision

`Request` is an operational question between project actors, not a Product Owner decision. It carries a typed Workflow Request and returns to implementation through the workflow contract.

`Human Decision` is reserved for a genuine Product Owner decision. It must not be used for missing engineering discovery, ordinary implementation questions, or validation defects.

## Selection and WIP

`nomos_next_work_item` reads the live Taiga order. With the current active workflow it selects the first eligible waiting Task and enforces a maximum of three active Tasks. Selection is not a reservation: re-read immediately before transition.

## Creating cards

Before creating a Story or Task, read `nomos_get_card_contract`. The currently verified contract requires:

- Story: `Goal`, `Context`, `Scope`, `Acceptance Criteria`, `Dependencies`.
- Task: `Execution Type`, `Purpose`, `Context`, `What to do`, `Deliverables`, `Acceptance / Evidence`, `TDD Strategy`, `Do not`, `Dependencies`, `Documentation`, `Execution Notes`.

Use the Taiga Connector creation tools for supported card creation. Creation and assignment rules are enforced by the current Connector/NOMOS contracts; do not invent a second Markdown backlog.

## What to read before acting

1. `nomos_get_project` — project binding and live Connector statuses.
2. `nomos_get_workflow` for the **active** version — actual rules/settings/artifacts.
3. `nomos_get_task_context` — card, live state, owner, current round and required next artifacts.
4. `nomos_get_transitions` — allowed destinations and exact artifact contract.
5. `nomos_next_work_item` — only when selecting new work.
6. Git/source/tests — when the requested action depends on implementation evidence.

## Notifications

Notifications are pointers, never instructions. After a wake, read the pending notifications, re-read the Task context and live Taiga state, act only from that authoritative state, then mark consumed pointers with `nomos_read_notifications`.

The current notification/wake UI is **not yet production-complete**: message settings and wake log are global rather than project-scoped, message editors are hardcoded for Claude/GPT, wake metadata can fall back to generic values, re-notification timing is fixed, and live client presence/operator Inbox are not complete. These are live product gaps; do not document the current UI as if those behaviors were solved.

## Source-control boundary

This KB defines NOMOS/Taiga operation. Detailed GitLab CI/CD, runner, build, release, staging, publication and deployment procedures belong to the canonical GitLab MCP documentation and must not be copied here.
