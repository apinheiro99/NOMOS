---
type: artifact
id: validation-approval
name: Validation Approval
version: 1.0.0
---

## Author instructions

- Submit only the exact contract sections, in order; omit metadata and instructions.
- Use observed evidence, distinguish facts from assumptions, and disclose limitations.
- Use None only where the requirement permits it.

## Artifact contract

Requirement metadata: required = present and nonblank, not literal None; required_allow_none = present and nonblank, None permitted. All sections are present.

<!-- NOMOS:CONTRACT:BEGIN -->
**Commits validated**
<!-- NOMOS:REQUIREMENT: required -->
Identify exact commits independently reviewed.

**Cumulative diff review**
<!-- NOMOS:REQUIREMENT: required -->
Review cumulative diff against approved scope.

**Contracts rechecked**
<!-- NOMOS:REQUIREMENT: required -->
Verify binding contracts against actual behavior.

**Owners rechecked**
<!-- NOMOS:REQUIREMENT: required -->
Verify ownership and transition authority.

**Tests verified**
<!-- NOMOS:REQUIREMENT: required -->
Report independently verified tests and results.

**Runtime evidence verified**
<!-- NOMOS:REQUIREMENT: required_allow_none -->
Report independently verified runtime evidence or non-applicability.

**Regression hunt**
<!-- NOMOS:REQUIREMENT: required -->
Describe targeted independent regression checks and findings.

**Issues created**
<!-- NOMOS:REQUIREMENT: required_allow_none -->
List actual issue references or None.

**Known limits**
<!-- NOMOS:REQUIREMENT: required_allow_none -->
Disclose remaining limitations and unverified behavior.

**PO gates not run**
<!-- NOMOS:REQUIREMENT: required_allow_none -->
Identify outstanding PO gates or None.

**Verdict**
<!-- NOMOS:REQUIREMENT: required -->
State approval or rejection with rationale and remaining conditions.

<!-- NOMOS:CONTRACT:END -->
