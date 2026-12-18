---
type: artifact
id: implementation-blueprint
name: Implementation Blueprint
version: 1.4.2
---

## Author instructions

- Submit only the exact contract sections, in order; omit metadata and instructions.
- Use observed evidence, distinguish facts from assumptions, and disclose limitations.
- Use None only where the requirement permits it.
- GPT must complete and deliver every non-code input before handoff: authored templates, fixtures that are business inputs, exact schemas, identifiers, configuration data, decisions and acceptance examples. Supply actual files or complete text, not placeholders or instructions for Claude to author them.
- Inspect source and tests, consult global RAG and authoritative external sources, and resolve blocking decisions. Expand the Task TDD Strategy into a detailed test-first plan.
- Before transition, GPT must provide an exhaustive, verified, task-specific inventory: exact source/test/config paths and symbols, current behavior, consumers, dependencies, fixtures, data, versioned contracts, compatibility risks, test commands and evidence. State explicitly what is unchanged.
- Every requested implementation must have concrete executor-ready scope and acceptance examples; no audit, discovery, research, architectural decision or input authoring may be delegated to Claude. If there is no proven change to implement, do not transition to In Progress.
- Record exact branch/base, commit policy, input paths and verification. Do not hand off until the input inventory is complete. Claude owns implementation code.

## Mandatory execution classification

Before any To Do -> In Progress transition, classify the Task by its required **Execution Type**. Exactly one value is allowed:

- **Implementation** — concrete product code, tests, or code-owned configuration must be written or changed. This is executor work and may be handed to the configured implementation actor.
- **Investigation** — research, audit, diagnosis, analysis, or evidence gathering. GPT executes it; do not hand it to a code executor.
- **Documentation** — creation, correction, or consolidation of documentation without product-code implementation. GPT executes it; do not hand it to a code executor.
- **Operation** — Git/GitLab, CI/CD, deployment, infrastructure, or operational configuration work. GPT executes it unless the configured actor policy explicitly changes.

`Validation` is not an Execution Type; it is a workflow state. Actor names are not part of this artifact contract: actor selection is derived from the project configuration for the selected Execution Type. If the Task is not **Implementation**, do not create an implementation handoff for a code executor.

## Mandatory GPT preflight checklist (before To Do -> In Progress)

Every item below is a **hard gate**, not an instruction to the executor. Record the supporting file:line, test output, artifact path, or decision in the corresponding contract section. A claim of "checked" without evidence is a failure.

- [ ] **Classify execution:** record exactly one Execution Type — Implementation, Investigation, Documentation, or Operation — and verify that the selected actor follows the project mapping for that type. Only Implementation may proceed as a code-executor handoff.
- [ ] **Read the actual Task and dependencies:** verify the current Taiga/NOMOS card, approved scope, acceptance criteria, predecessors, current branch, dirty files and versioned workflow.
- [ ] **Trace the complete relevant code path:** inspect source, call sites, writers, persistence, API, connector, UI and tests as applicable; provide the task-specific ownership/consumer matrix with exact file:line evidence. Do not substitute filenames or presumed architecture for tracing.
- [ ] **Finish GPT-owned discovery:** reproduce the defect or establish the exact approved change; identify root cause, affected inputs, exact implementation locations and unchanged boundaries. If the Task is an audit, deliver its findings and inventory **before** handoff, not as Claude's first assignment.
- [ ] **Resolve decisions and provide inputs:** settle architecture, schemas, fixtures, examples, configuration and data needed for implementation. Obtain PO approval for decisions outside delegated authority. No placeholders or "investigate/decide/design" steps for Claude.
- [ ] **Specify executable TDD:** named RED tests, exact test files, fixtures/doubles, commands, expected failures, minimal GREEN change, regression/negative tests and acceptance evidence. RED must target a demonstrated defect or an approved new behavior; never manufacture a failure for a no-op audit.
- [ ] **Verify feasibility independently:** check that all prerequisites and tools exist, the implementation is bounded, and no unanswered question can reasonably force a Request. Review the proposed handoff adversarially from the executor's perspective.
- [ ] **Go/no-go:** if any item is incomplete or unproven, **DO NOT** execute the NOMOS transition. Finish GPT work or request a real PO decision. If no implementation remains, report the audit/no-op without sending Claude to In Progress.

This checklist is a manual GPT release gate until NOMOS enforces it mechanically; its presence in the template does not by itself implement server-side enforcement.

## Artifact contract

Requirement metadata: required = present and nonblank, not literal None; required_allow_none = present and nonblank, None permitted. All sections are present.

<!-- NOMOS:CONTRACT:BEGIN -->
**Execution Type**
<!-- NOMOS:REQUIREMENT: required -->
Write exactly one value: Implementation, Investigation, Documentation, or Operation.

**Objective**
<!-- NOMOS:REQUIREMENT: required -->
State the exact outcome and scope.

**Verified baseline**
<!-- NOMOS:REQUIREMENT: required -->
Record inspected source paths, symbols, lines, tests, observed behavior and material RAG and external findings; distinguish facts from assumptions.

**Execution context**
<!-- NOMOS:REQUIREMENT: required -->
Identify branch, environment, prerequisites and execution constraints.

**Problem model**
<!-- NOMOS:REQUIREMENT: required -->
State the reproduced defect or exact approved change, observed versus expected behavior, cause and boundaries. For an audit with no demonstrated change, explicitly prohibit executor handoff.

**Binding contracts**
<!-- NOMOS:REQUIREMENT: required -->
Identify exact workflow, API, schema and acceptance contracts; supply complete non-code inputs.

**Architecture / owners**
<!-- NOMOS:REQUIREMENT: required -->
Identify component responsibilities and approved constraints.

**Files / interfaces**
<!-- NOMOS:REQUIREMENT: required -->
Provide the complete, verified source/test/config inventory: exact paths, symbols, current behavior, call sites, consumers, dependencies, fixtures and version selectors. Identify each concrete executor change and each unchanged boundary; identify all completed non-code inputs. No generic investigation tasks.

**Invariants**
<!-- NOMOS:REQUIREMENT: required -->
List behavior and contracts to preserve.

**Risks / traps**
<!-- NOMOS:REQUIREMENT: required_allow_none -->
Identify concrete failure modes and regressions.

**TDD knowledge check**
<!-- NOMOS:REQUIREMENT: required -->
Record applicable testing principles and concrete implications.

**TDD test plan**
<!-- NOMOS:REQUIREMENT: required -->
Expand Task TDD Strategy into exact test locations, named RED cases, inputs, fixtures, doubles, expected results, commands, GREEN/REFACTOR gates and regression coverage. No discovery or test design delegated to executor.

**External proof plan**
<!-- NOMOS:REQUIREMENT: required_allow_none -->
Specify independent runtime, integration and external verification.

**Evidence expected at handoff**
<!-- NOMOS:REQUIREMENT: required -->
Specify required test outputs, changed files, verification and deviations.

**Operational steps and gates**
<!-- NOMOS:REQUIREMENT: required -->
Give ordered steps, branch, commit policy, prerequisites and approval gates; confirm all GPT-owned inputs exist.

**Prohibited actions**
<!-- NOMOS:REQUIREMENT: required -->
State explicit exclusions and forbidden changes.

**Stop condition**
<!-- NOMOS:REQUIREMENT: required -->
Define objective completion and escalation conditions. Before handoff GPT must answer: can Claude complete without a Request for missing inventory, requirements, test data or architecture? If yes is not evidence-backed, block transition and finish GPT work first.

**Open questions**
<!-- NOMOS:REQUIREMENT: required_allow_none -->
List unresolved nonblocking questions; resolve blockers before handoff.

<!-- NOMOS:CONTRACT:END -->
