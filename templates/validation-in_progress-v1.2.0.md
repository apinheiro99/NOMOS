---
type: artifact
id: correction-blueprint
name: Correction Blueprint
version: 1.2.0
---

## Author instructions

- Submit only the exact contract sections, in order; omit metadata and instructions.
- Use observed evidence, distinguish facts from assumptions, and disclose limitations.
- Use None only where the requirement permits it.
- GPT must complete and deliver every non-code input before handoff: authored templates, fixtures that are business inputs, exact schemas, identifiers, configuration data, decisions and acceptance examples. Supply actual files or complete text, not placeholders or instructions for Claude to author them.
- Inspect source and tests, consult global RAG and authoritative external sources, and resolve blocking decisions. Expand the Task TDD Strategy into a detailed test-first plan.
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
Explain cause, affected behavior and boundaries.

**Cumulative audit scope**
<!-- NOMOS:REQUIREMENT: required -->
Define full prior and current changes subject to revalidation.

**Binding contracts**
<!-- NOMOS:REQUIREMENT: required -->
Identify exact workflow, API, schema and acceptance contracts; supply complete non-code inputs.

**Architecture / owners**
<!-- NOMOS:REQUIREMENT: required -->
Identify component responsibilities and approved constraints.

**Implementation scope**
<!-- NOMOS:REQUIREMENT: required -->
Specify correction boundaries and exact changes required.

**Files / interfaces**
<!-- NOMOS:REQUIREMENT: required -->
List exact paths, symbols, interfaces and changes; identify all completed non-code inputs.

**Invariants**
<!-- NOMOS:REQUIREMENT: required -->
List behavior and contracts to preserve.

**Unchanged verified invariants**
<!-- NOMOS:REQUIREMENT: required -->
Identify previously verified behavior that must remain unchanged.

**Risks / traps**
<!-- NOMOS:REQUIREMENT: required_allow_none -->
Identify concrete failure modes and regressions.

**TDD knowledge check**
<!-- NOMOS:REQUIREMENT: required -->
Record applicable testing principles and concrete implications.

**TDD test plan**
<!-- NOMOS:REQUIREMENT: required -->
Expand Task TDD Strategy into exact test locations, cases, fixtures, doubles, expected results and commands; RED, GREEN, REFACTOR.

**Cumulative revalidation matrix**
<!-- NOMOS:REQUIREMENT: required -->
Specify tests for corrected and previously validated behavior.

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
Define completion and escalation conditions.

**Open questions**
<!-- NOMOS:REQUIREMENT: required_allow_none -->
List unresolved nonblocking questions; resolve blockers before handoff.

<!-- NOMOS:CONTRACT:END -->
