---
type: artifact
id: blocker-report
name: Blocker Report
version: 1.0.0
---

## Author instructions

- Submit only the exact contract sections, in order; omit metadata and instructions.
- Use observed evidence, distinguish facts from assumptions, and disclose limitations.
- Use None only where the requirement permits it.

## Artifact contract

Requirement metadata: required = present and nonblank, not literal None; required_allow_none = present and nonblank, None permitted. All sections are present.

<!-- NOMOS:CONTRACT:BEGIN -->
**Finding**
<!-- NOMOS:REQUIREMENT: required -->
State concrete blocker and affected work.

**Evidence**
<!-- NOMOS:REQUIREMENT: required -->
Provide reproducible evidence and exact locations.

**Blocked note**
<!-- NOMOS:REQUIREMENT: required -->
Explain why execution cannot safely continue.

**Issue reference**
<!-- NOMOS:REQUIREMENT: required_allow_none -->
Provide existing issue reference or None.

**Required predecessor work**
<!-- NOMOS:REQUIREMENT: required -->
Identify prerequisite work needed to resume.

<!-- NOMOS:CONTRACT:END -->
