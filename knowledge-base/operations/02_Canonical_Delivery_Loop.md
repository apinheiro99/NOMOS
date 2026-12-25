---
title: NOMOS Canonical Story Task and Delivery Loop
version: 1.2.0
updated: 2026-12-25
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

Define the reusable operating sequence for Product Owner, GPT, Claude Code, NOMOS, Taiga, and source-control integration. GitLab delivery mechanics are outside this Knowledge Base and belong to the GitLab MCP documentation.

## Roles

- **GPT** — operational administrator: discovers, plans, authors required non-code inputs/artifacts, requests governed transitions, validates implementation, owns Git/MR/CI/integration, and closes work through NOMOS.
- **Claude Code** — code executor: receives only bounded implementation work already prepared for execution; supplies Execution Handoff when requesting Validation; does not own workflow administration, governed Taiga mutation, or Story integration.
- **Product Owner (Andre)** — product/architecture decisions and Human Decision gates that genuinely require a human.

## Agent responsibilities and delegation

GPT owns research (RAG and web), repository discovery, file and symbol searches, planning, diagnosis, independent test execution, and operational scripts used to collect evidence. GPT does not implement or repair product code. Claude Code owns implementation, product-code corrections and the creation or modification of product tests, even when the root cause is an incomplete GPT Blueprint.

GPT tokens are cheaper than Claude Code tokens. GPT must perform any investigation or test execution it can accomplish with its available tools, including scripts, database queries, and repository searches. Do not delegate routine discovery or test execution to Claude Code. An exception is allowed only when GPT cannot obtain the required evidence using available tools or scripts; explain the concrete limitation and request a narrowly bounded investigation.

Both agents maintain this living Knowledge Base as operating practices evolve. Record approved responsibilities, constraints, and procedures in their canonical documents, not solely in chat. While NOMOS lacks enforcement, agents follow these documented rules; as NOMOS gains autonomy, its workflow and permissions should enforce them. The Knowledge Base does not override live workflow authorization. Coordinate documentation edits with concurrent implementation; isolate documentation commits and avoid touching the executor's uncommitted code.

## Canonical loop

1. GPT reads live NOMOS/Taiga and Git/GitLab state.
2. A Story integration branch is created from a valid `main`. The Story MR targets `main` and remains open while its Tasks are integrated.
3. GPT selects independent Tasks up to the active workflow's `maxActiveTasks`.
4. Before To Do -> In Progress, GPT completes the expensive discovery and authors the required Blueprint. The executor receives implementation, not open-ended investigation.
5. NOMOS evaluates the transition under the **active immutable WorkflowVersion** and, if allowed, applies the governed effects through the Connector.
6. Claude implements only the assigned/In Progress Task and requests Validation through NOMOS with the required Execution Handoff.
7. GPT validates code, scope, contracts, regressions, and evidence. Any required product-code or product-test change returns to Claude with a bounded Correction Blueprint after GPT establishes the concrete need. GPT runs feasible independent checks itself.
8. GPT integrates the approved Task according to the repository policy and obtains the required source-control validation evidence. Local tests do not replace required integrated validation.
9. Failed integrated validation is diagnosed by GPT before correction; all required product-code and product-test changes return to Claude. Successful validation establishes the accepted SHA.
10. Do not manufacture a new commit merely to close a Task. Request Validation -> Done using the already-validated evidence.
11. After the final Task, the validated Story is eligible for integration subject to the repository gates.
12. GitLab delivery mechanics are intentionally not duplicated here; use the canonical GitLab MCP documentation when needed.

## Token-efficient validation and release

Preserve Blueprint and Handoff quality and mandatory research while minimizing redundant tool calls, repeated reads and unnecessary output. Use NOMOS MCP for governed work and the active artifact contracts.

1. For each Task, independently review the executor's diff, Handoff, focused test evidence, contracts and the immediately affected surrounding code for regressions. Do not routinely rerun tests already evidenced by Claude; run additional checks only for a concrete evidence gap or mandatory gate. GitLab runs the integrated suite.
2. If the focused review passes, commit, integrate and push according to repository policy. Run required staging/deployment gates where applicable. Do not poll CI repeatedly; when the Product Owner supplies pipeline status, verify the relevant SHA and result once before relying on it.
3. Keep the Story MR ready but do not enable merge before final approval. After the last Task passes integrated CI, perform a separate, broader cumulative Story audit covering all integrated changes, interfaces, regressions and release readiness.
4. Only after that audit and all required gates pass, authorize the Story MR merge into main and allow the canonical release pipeline to generate the version. Never substitute a green pipeline for the independent review.

## Story queue continuity

The Story queue is circular: the first Story is the next integration unit. After a Story is completed and integrated, move it below the last Story in the Sprint so the next Story becomes visible without maintaining a parallel Markdown backlog. Confirmed work belongs in a card, not in a chat-only backlog.

## Executor command

When the Task is already assigned, In Progress, and its governed handoff is complete, the executor should need only the minimal instruction:

`Execute the tasks assigned to you.`

The executor then reads authoritative NOMOS context. External prompts must not become a second source of execution truth.

## WIP and parallelism

`maxActiveTasks` is a governance limit, not an integration batch size. Parallel Tasks must be genuinely independent or explicitly dependency-gated. Task branches are optional isolation tools; the Story remains the integration unit. Worktrees are reserved for genuine concurrent checkout needs and are not the normal workflow.

## Completion rule

A Task is not done because local tests pass. It is done only after required validation, the relevant green CI evidence, and the governed NOMOS transition.

## See also

- [[../workflow/02_Handoff_and_Validation_Gates|Handoff and validation gates]]
