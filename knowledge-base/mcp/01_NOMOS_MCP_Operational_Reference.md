---
title: NOMOS MCP Operational Reference
version: 1.0.0
updated: 2026-12-19
status: active
doc_type: reference
domain: nomos-mcp
authority: canonical
source_of_truth: true
rag:
  index: true
---

# NOMOS MCP Operational Reference

## Scope

Use this reference to choose the NOMOS operation before falling back to lower-level Connector tools.

## Read operations

| Need | NOMOS tool |
|---|---|
| List governed projects | `nomos_list_projects` |
| Read project + live Connector statuses | `nomos_get_project` |
| Read workflow version | `nomos_get_workflow` |
| Simulate without writing | `nomos_simulate_transition` |
| Read currently possible transitions/artifacts | `nomos_get_transitions` |
| Read card creation contract | `nomos_get_card_contract` |
| Recover everything needed from a Task pointer | `nomos_get_task_context` |
| Select next eligible Task under live order/WIP | `nomos_next_work_item` |
| Read notification pointers | `nomos_get_notifications` |
| Read actor policy | `nomos_list_actors` |

Every other capability (templates, retention, default workflow, wake settings, drift, activation plan, audit history) and who may call it: [docs/mcp-capabilities.md](../../docs/mcp-capabilities.md).

## Governed write operations

| Need | NOMOS tool | Critical rule |
|---|---|---|
| Move Task/Story | `nomos_execute_transition` | This is the status-change path; supply required artifact exactly as advertised |
| Create workflow draft | `nomos_create_draft` | Base it on the intended version |
| Save draft | `nomos_save_draft` | Send the revision you read; retry by re-reading on conflict |
| Rename workflow | `nomos_rename_workflow` | Metadata only; does not change workflow behavior |
| Activate workflow | `nomos_activate_workflow` | Activated version becomes immutable |
| Replace actor policy | `nomos_save_actors` | Read current revision first |
| Mark notifications read | `nomos_read_notifications` | Does not change Task state |

## Transition discipline

1. Read Task context/live state.
2. Read transitions if artifact/destination contract is not already known.
3. Build the exact artifact required by the active workflow.
4. Execute once with an idempotency key.
5. Interpret ALLOW/DENY/UNCERTAIN literally.
6. Never bypass a DENY through a direct governed Taiga mutation.
7. Never blindly repeat UNCERTAIN.

## Connector operations

Direct Connector tools are appropriate for non-governed properties and supported administrative/read operations. Admission must block direct mutation when the active workflow governs the same property.

## Card descriptions

Task/Story creation uses versioned description contracts from `templates/`. Invalid missing/extra/repeated/out-of-order/blank sections are rejected rather than repaired. Bulk Task/Story creation is not the normal contract; use unit create operations.

## Validation of card-description contracts

For a real Taiga proof, use the staging E2E suite: `npm run test:staging` runs `tests/staging/mcp.ts`. Its description-contract coverage creates its own test project/cards, verifies round-trip equality, verifies invalid descriptions are rejected without mutating Taiga, verifies an update without `description` leaves the existing description intact, rejects unsupported bulk creation, and verifies workflow state is unchanged by the test. Never point this E2E at production Taiga.

For local server tests, `npm test -w @nomos/server` requires `DATABASE_URL` for database-backed coverage. Without it, database tests may be skipped; inspect the skipped count rather than treating a superficially green run as full proof.

## Templates

Over MCP: create or duplicate with `nomos_create_template`, check with `nomos_preview_template`, publish one new version with `nomos_revise_template` (send `base_version`; NOMOS numbers it, or takes a `version` above the newest chosen by hand, as the screen does), and point a workflow draft at it with `nomos_set_draft_template`. Do not copy template content into `nomos_save_draft` by hand: it is refused when it differs from the library.

Edit source templates only under `templates/` and bootstrap seeds under `defaults/`. `npm run build -w @nomos/shared` validates/regenerates derived shared content. Editing a source template does not mutate already-persisted workflows/presets.

## Source traceability

The executable tool registration is in `packages/server/src/tools.ts`. When this reference and runtime disagree, inspect current source/runtime and correct this KB rather than trusting stale prose.

## Template metadata, field rules and author instructions

The versioned template library stores body, `fieldRules` and nullable `agentInstructions` separately. `NULL` means unknown historical guidance; an empty string means explicitly cleared. Migration `0027` recovers guidance for 21 exact-matching historical versions only. The Templates editor separates collapsible Template Settings (metadata, per-heading Required / Required with None / Optional, agent guidance) from Template Text. Publishing creates a new immutable version; older versions are read-only. Per-heading instructions derive from the template body, not an independent editor. `Execution Type` remains required when present. New `__proto__` headings are rejected; `constructor` and `toString` are valid own-key names.

`nomos_get_card_contract`, `nomos_get_task_context` and transition introspection advertise the selected rules and author guidance. Required rejects `None`; required-allow-none accepts it; optional sections can be omitted. Task/Story description writes are validated before the Taiga connector and are never silently repaired. Referenced workflow artifacts hydrate the exact pinned template version. Neither general agent instructions nor per-heading instructions are inserted into authored card descriptions or transition artifacts.
