---
title: NOMOS Canonical Story Task and Delivery Loop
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

# NOMOS Canonical Story, Task, and Delivery Loop

## Objective

Define the reusable operating sequence for Product Owner, GPT, Claude Code, NOMOS, Taiga, Git, GitLab, and CI/CD.

## Roles

- **GPT** — operational administrator: discovers, plans, authors required non-code inputs/artifacts, requests governed transitions, validates implementation, owns Git/MR/CI/integration, and closes work through NOMOS.
- **Claude Code** — code executor: receives only bounded implementation work already prepared for execution; supplies Execution Handoff when requesting Validation; does not own workflow administration, governed Taiga mutation, Story integration, tag, or deployment.
- **Product Owner (Andre)** — product/architecture decisions and Human Decision gates that genuinely require a human.

## Canonical loop

1. GPT reads live NOMOS/Taiga and Git/GitLab state.
2. A Story integration branch is created from a valid `main`. The Story MR targets `main` and remains open while its Tasks are integrated.
3. GPT selects independent Tasks up to the active workflow's `maxActiveTasks`.
4. Before To Do -> In Progress, GPT completes the expensive discovery and authors the required Blueprint. The executor receives implementation, not open-ended investigation.
5. NOMOS evaluates the transition under the **active immutable WorkflowVersion** and, if allowed, applies the governed effects through the Connector.
6. Claude implements only the assigned/In Progress Task and requests Validation through NOMOS with the required Execution Handoff.
7. GPT validates code, scope, contracts, regressions, and evidence. Material correction returns to In Progress with a Correction Blueprint; a small objective correction may be performed by GPT when authorized.
8. GPT integrates the approved Task into the Story branch, creates the necessary commit(s), performs **one deliberate push**, and follows the Story-branch pipeline. Local tests do not replace CI.
9. Red pipeline: diagnose first. Small fix may be corrected/revalidated by GPT; substantial implementation returns to Claude. Green pipeline: the SHA is validated.
10. Do not create another commit/push merely to close a Task. Request Validation -> Done through NOMOS on the already-green SHA.
11. After the final Task, the green Story tip is eligible for Story -> `main` integration subject to GitLab gates.
12. `main` is protected. Integration occurs by MR, not direct push. Current GitLab configuration uses merge commits, so the resulting `main` SHA differs from the Story tip.
13. The `main` pipeline performs delivery on the merge commit: tag -> build/release -> staging -> staging gate/E2E -> production.

## Story queue continuity

The Story queue is circular: the first Story is the next integration unit. After a Story is completed and integrated, move it below the last Story in the Sprint so the next Story becomes visible without maintaining a parallel Markdown backlog. Confirmed work belongs in a card, not in a chat-only backlog.

## Executor command

When the Task is already assigned, In Progress, and its governed handoff is complete, the executor should need only the minimal instruction:

`Execute as tasks atribuídas a você.`

The executor then reads authoritative NOMOS context. External prompts must not become a second source of execution truth.

## WIP and parallelism

`maxActiveTasks` is a governance limit, not an integration batch size. Parallel Tasks must be genuinely independent or explicitly dependency-gated. Task branches are optional isolation tools; the Story remains the integration unit. Worktrees are reserved for genuine concurrent checkout needs and are not the normal workflow.

## Git without surprises

Do not commit, push implementation changes, or merge without explicit authorization. Creating a branch/MR envelope does not authorize artificial commits. A push is an operational side effect because it triggers CI; do it deliberately.

## Completion rule

A Task is not done because local tests pass. It is done only after required validation, the relevant green CI evidence, and the governed NOMOS transition.

## See also

- [[../workflow/02_Handoff_and_Validation_Gates|Handoff and validation gates]]
