---
title: NOMOS Handoff and Validation Gates
version: 1.0.0
updated: 2026-12-19
status: active
doc_type: procedure
domain: nomos-workflow
authority: canonical
source_of_truth: true
rag:
  index: true
---

# NOMOS Handoff and Validation Gates

## Objective

Prevent incomplete discovery from being delegated to a code executor and prevent unverified implementation from being accepted.

## Pre-handoff gate

Before To Do/Request -> In Progress, GPT must verify against the same exact base SHA:

- live Task and dependencies;
- active WorkflowVersion and destination artifact contract;
- Story/Task branch and ancestry from current `main`;
- complete relevant source/test/config path and symbol inventory;
- current behavior and expected behavior;
- consumers, dependencies, interfaces, versioned contracts, fixtures, and data;
- product/architecture decisions already resolved;
- concrete TDD RED/GREEN/REFACTOR plan and commands;
- material RAG/external evidence when relevant;
- unchanged boundaries and prohibited actions.

GPT authors every required non-code input before handoff: schemas, business fixtures, identifiers, configuration data, templates, decisions, and acceptance examples.

## Mandatory question

> **Will Claude need to open Request because information GPT could have discovered is missing?**

If the answer is yes, unknown, or unsupported by evidence, do not transition. Finish GPT-owned discovery first.

## Execution classification

Only a concrete **Implementation** task should be handed to the code executor. Investigation, documentation, operational Git/CI work, and validation remain GPT work unless actor policy explicitly says otherwise.

## Validation gate

When Claude requests Validation, GPT independently verifies:

1. changed files and scope;
2. implementation against the Blueprint and Task contract;
3. tests and negative/regression cases;
4. no unauthorized architecture or unrelated cleanup;
5. generated artifacts/configuration where applicable;
6. branch/commit state;
7. required local evidence;
8. Story-branch CI after integration/push.

A substantial defect returns to In Progress with a bounded Correction Blueprint. A small deterministic correction may be made by GPT when authorized.

## Closing gate

Do not manufacture a new commit just to close the card. A green validated SHA remains the evidence for Validation -> Done.

## See also

- [[01_Governed_Transitions_and_Admission|Governed transitions and admission]]
- [[../operations/02_Canonical_Delivery_Loop|Canonical delivery loop]]
