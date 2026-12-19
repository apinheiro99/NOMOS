---
title: NOMOS Governed Transitions and Admission Boundary
version: 1.0.0
updated: 2026-12-19
status: active
doc_type: concept
domain: nomos-workflow
authority: canonical
source_of_truth: true
rag:
  index: true
---

# NOMOS Governed Transitions and Admission Boundary

## Core authority

> **Taiga owns operational state and ordering. NOMOS owns eligibility and governance for operations that pass through NOMOS.**

NOMOS does not maintain a competing live work queue. It evaluates the current external state against an active, versioned workflow.

## Governed status changes

For Task/Story status, `nomos_execute_transition` is the operational path. Read `nomos_get_transitions` first when the destination contract/artifact is not already known.

A transition result has governance meaning:

- **ALLOW** — the transition/effects were applied.
- **DENY** — nothing was written; inspect the reason and allowed destinations.
- **UNCERTAIN** — the Connector outcome is unknown; do **not** blindly repeat the write.
- **busy/error** — retry only according to the returned contract.

## Admission boundary

A direct Connector operation is legitimate only for properties not governed by the active workflow. If an operation's `mutates_properties` intersects the active `governed_properties`, the admission boundary must deny bypass.

Never use a direct Taiga tool to "make the board match" after NOMOS denied a governed transition.

## Workflow versions

Active workflow versions are immutable. To change governance:

1. read the current workflow;
2. create a draft based on the intended version;
3. edit the complete document;
4. save with the revision read, preserving optimistic concurrency;
5. activate the draft explicitly;
6. re-read live state before relying on the new rules.

Changing a template file does not retroactively mutate a persisted WorkflowVersion.

## External Taiga changes

Taiga remains authoritative for externally changed state/order. A webhook is an observational input, not a second workflow authority. Re-read live state before deciding what to do after an external event.

## Fail-closed rule

Ambiguous governance, identity, workflow version, artifact contract, or Connector outcome must not be converted into permission.

## See also

- [[02_Handoff_and_Validation_Gates|Handoff and validation gates]]
- [[../mcp/01_NOMOS_MCP_Operational_Reference|NOMOS MCP operational reference]]
