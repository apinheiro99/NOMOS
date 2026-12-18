---
type: artifact
id: implementation-blueprint
name: Implementation Blueprint
version: 1.4.0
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

## Artifact contract

Requirement metadata: required = present and nonblank, not literal None; required_allow_none = present and nonblank, None permitted. All sections are present.

<!-- NOMOS:CONTRACT:BEGIN -->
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
