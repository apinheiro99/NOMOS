---
type: artifact
id: implementation-blueprint
name: Implementation Blueprint
version: 1.1.0
---

## Author instructions

- Inspect the actual source, configuration and tests before preparing the handoff. Record exact paths, symbols, line ranges and verified behavior.
- Consult the RAG and relevant authoritative external sources; record findings and references that materially inform the plan.
- Resolve blocking architectural decisions with the Product Owner before handoff. Do not invent requirements or expand scope.
- Provide precise implementation directions, not implementation code.
- Prepare the detailed test-first plan before implementation, including RED, GREEN and REFACTOR evidence where applicable.
- Follow the requirement declared beneath each section heading. For required_allow_none, use None when not applicable; explain exceptions where relevant. Do not submit requirement metadata.
- Submit only the contract sections as artifact content, using their exact names. Do not submit these author instructions or the boundary markers.

## Artifact contract

Requirement metadata: `required` = present, nonblank, not the literal None; `required_allow_none` = present, nonblank, literal None permitted; `optional` = may be absent, but must be nonblank if supplied. NOMOS checks structure only, not semantic quality. V13 requires all 15 sections, so none are optional in this version.

<!-- NOMOS:CONTRACT:BEGIN -->
**Objective**
<!-- NOMOS:REQUIREMENT: required -->
State the exact task outcome and scope.

**Verified baseline**
<!-- NOMOS:REQUIREMENT: required -->
Record inspected source paths, line ranges, current behavior, relevant tests and observed evidence. Distinguish verified facts from assumptions.

**Problem model**
<!-- NOMOS:REQUIREMENT: required -->
Explain the cause, affected behavior and boundary conditions.

**Binding contracts**
<!-- NOMOS:REQUIREMENT: required -->
Identify applicable workflow, API, schema and acceptance contracts.

**Architecture / owners**
<!-- NOMOS:REQUIREMENT: required -->
Identify existing component responsibilities and approved architectural constraints.

**Files / interfaces**
<!-- NOMOS:REQUIREMENT: required -->
List exact paths, symbols and relevant line ranges. Specify what must change and where, without supplying implementation code.

**Invariants**
<!-- NOMOS:REQUIREMENT: required -->
List behavior and contracts that must remain unchanged.

**Risks / traps**
<!-- NOMOS:REQUIREMENT: required_allow_none -->
Identify failure modes, regressions and implementation pitfalls. Cite relevant RAG and authoritative external sources.

**Focused test matrix**
<!-- NOMOS:REQUIREMENT: required -->
Provide the detailed TDD test plan: test locations, scenarios, inputs, expected outcomes, fixtures, doubles, commands and regression coverage. Specify RED before implementation, GREEN and REFACTOR verification. Justify non-applicable TDD for documentation-only work.

**External proof plan**
<!-- NOMOS:REQUIREMENT: required_allow_none -->
Specify independent integration, runtime or external verification and relevant sources; use None when not applicable.

**Evidence expected at handoff**
<!-- NOMOS:REQUIREMENT: required -->
Specify required test outputs, changed files, verification results and deviations.

**Operational steps and gates**
<!-- NOMOS:REQUIREMENT: required -->
Give the ordered execution plan, prerequisites, approval gates and verification commands.

**Prohibited actions**
<!-- NOMOS:REQUIREMENT: required_allow_none -->
State explicit scope exclusions and forbidden changes.

**Stop condition**
<!-- NOMOS:REQUIREMENT: required -->
Define completion and conditions requiring escalation.

**Open questions**
<!-- NOMOS:REQUIREMENT: required_allow_none -->
List unresolved decisions or write None. Resolve blocking questions before implementation.

<!-- NOMOS:CONTRACT:END -->
