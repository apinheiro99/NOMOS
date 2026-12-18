---
type: description
id: task-description
name: Task description
version: 1.1.0
---

## Author instructions

- Inspect the relevant code, configuration, tests and existing cards before defining the Task. Consult RAG and authoritative external sources when relevant; record material findings in Context.
- Classify the Task with exactly one Execution Type: Implementation, Investigation, Documentation, or Operation. Validation is a workflow state, not an Execution Type.
- Keep the Task within its parent Story and define a coherent, independently verifiable scope. Resolve blocking decisions with the Product Owner.
- Specify outcomes and constraints, not implementation code. Keep Acceptance / Evidence observable and measurable.
- State the TDD Strategy at behavior, risk and test-level granularity; reserve detailed scenarios, fixtures and commands for the Implementation Blueprint. Justify non-applicability.
- Avoid duplicating content across sections.
- Follow each section requirement. Submit only the contract headings and their content, in the declared order, using compact bold Markdown. Do not submit instructions, metadata or boundary markers.

## Description contract

Requirement metadata: `required` = present, nonblank, not the literal None; `required_allow_none` = present, nonblank, literal None permitted; `optional` = may be absent, but must be nonblank if supplied. NOMOS validates structure plus the four-value Execution Type semantic contract. All sections in this version must be present.

<!-- NOMOS:CONTRACT:BEGIN -->
**Execution Type**
<!-- NOMOS:REQUIREMENT: required -->
Write exactly one value: Implementation, Investigation, Documentation, or Operation.

**Purpose**
<!-- NOMOS:REQUIREMENT: required -->
State the objective and why the task matters.

**Context**
<!-- NOMOS:REQUIREMENT: required -->
Describe the verified baseline, problem, evidence and relevant references.

**What to do**
<!-- NOMOS:REQUIREMENT: required -->
Define the scope and expected behavior without unnecessarily prescribing implementation.

**Deliverables**
<!-- NOMOS:REQUIREMENT: required -->
List the concrete outputs required.

**Acceptance / Evidence**
<!-- NOMOS:REQUIREMENT: required -->
Define measurable acceptance criteria and required verification evidence. Use simple bullet lists for individual criteria.

**TDD Strategy**
<!-- NOMOS:REQUIREMENT: required -->
Identify behaviors, test levels, regressions and priority risks. Require test-first development where applicable; justify exceptions. Leave detailed cases and commands to the Implementation Blueprint.

**Do not**
<!-- NOMOS:REQUIREMENT: required -->
Specify prohibited actions, scope boundaries and invariants to preserve.

**Dependencies**
<!-- NOMOS:REQUIREMENT: required_allow_none -->
Identify prerequisites and blockers, or write None.

**Documentation**
<!-- NOMOS:REQUIREMENT: required_allow_none -->
Identify canonical documentation changes, or write None.

**Execution Notes**
<!-- NOMOS:REQUIREMENT: required_allow_none -->
Record relevant engineering constraints and guidance without repeating other sections, or write None.

<!-- NOMOS:CONTRACT:END -->
