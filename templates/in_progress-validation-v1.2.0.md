---
type: artifact
id: execution-handoff
name: Execution Handoff
version: 1.2.0
---

## Author instructions

- Submit only the exact contract sections, in order; omit metadata and instructions.
- Use observed evidence, distinguish facts from assumptions, and disclose limitations.
- Use None only where the requirement permits it.

## Artifact contract

Requirement metadata: required = present and nonblank, not literal None; required_allow_none = present and nonblank, None permitted. All sections are present.

<!-- NOMOS:CONTRACT:BEGIN -->
**Branch**
<!-- NOMOS:REQUIREMENT: required -->
Report exact branch and base commit.

**Commits**
<!-- NOMOS:REQUIREMENT: required_allow_none -->
Report exact commit SHAs and scope, or explain why none.

**Implementation**
<!-- NOMOS:REQUIREMENT: required -->
Summarize implemented behavior and decisions.

**Files changed**
<!-- NOMOS:REQUIREMENT: required -->
List changed paths and purpose.

**TDD RED**
<!-- NOMOS:REQUIREMENT: required -->
Report TDD RED evidence, commands and outcomes; justify non-applicability.

**TDD GREEN**
<!-- NOMOS:REQUIREMENT: required -->
Report TDD GREEN evidence, commands and outcomes; justify non-applicability.

**TDD REFACTOR**
<!-- NOMOS:REQUIREMENT: required -->
Report TDD REFACTOR evidence, commands and outcomes; justify non-applicability.

**Final verification**
<!-- NOMOS:REQUIREMENT: required -->
Report Final verification evidence, commands and outcomes; justify non-applicability.

**Typecheck**
<!-- NOMOS:REQUIREMENT: required -->
Report typecheck command and result.

**Knowledge sources consulted**
<!-- NOMOS:REQUIREMENT: required_allow_none -->
Identify material sources used, including GPT-provided research.

**Runtime / migration evidence**
<!-- NOMOS:REQUIREMENT: required_allow_none -->
Report runtime and migration evidence or explain non-applicability.

**External proof results**
<!-- NOMOS:REQUIREMENT: required_allow_none -->
Report independent proof outcomes or non-applicability.

**Migrations / service actions**
<!-- NOMOS:REQUIREMENT: required_allow_none -->
List actual migrations and service actions or None.

**Deviations**
<!-- NOMOS:REQUIREMENT: required_allow_none -->
Identify departures from Blueprint and rationale.

**Known limits**
<!-- NOMOS:REQUIREMENT: required_allow_none -->
Disclose remaining limitations and unverified behavior.

**Bug hunt**
<!-- NOMOS:REQUIREMENT: required -->
Report targeted regression and failure-mode investigation.

**Unrelated findings**
<!-- NOMOS:REQUIREMENT: required_allow_none -->
Report unrelated findings without implementing them.

**Prohibited actions not performed**
<!-- NOMOS:REQUIREMENT: required -->
Confirm prohibited actions were avoided; disclose exceptions.

**Working tree notes**
<!-- NOMOS:REQUIREMENT: required_allow_none -->
Report branch status, dirty files and preserved unrelated changes.

<!-- NOMOS:CONTRACT:END -->
