---
title: Standard Knowledge Base Document Template
alias: Standard Template
version: 2.7.1
updated: 2026-12-16
status: active
doc_type: standard
domain: knowledge-management
authority: canonical
source_of_truth: false
rag:
  index: true
---

# {{Document Title}}

## Template version history

| Version | Date | Change |
|---|---|---|
| 2.7.1 | 2026-12-16 | History at the beginning, complete types, structures aligned with framework |
| 2.7.0 | 2026-12-05 | Previous current template |

> [!NOTE]
> This file is a template. Remove instructions and non-applicable sections. Never invent content merely to fill structure.

## Frontmatter to copy

```yaml
---
title: "{{Full title}}"
version: 1.0.0
updated: "{{YYYY-MM-DD}}"
status: active
doc_type: "{{concept | procedure | troubleshooting | reference | checklist | decision | incident | status | index | standard}}"
domain: "{{domain}}"
authority: "{{canonical | supporting | historical}}"
source_of_truth: false
rag:
  index: true
---
```

Optional fields, only when useful:

```yaml
alias: "{{Short name}}"
tags:
  - "{{tag1}}"
created: "{{YYYY-MM-DD}}"
supersedes: "{{Previous_document.md}}"
scope:
  - "{{subject}}"
```

# Version history

| Version | Date | Change |
|---|---|---|
| {{latest version}} | {{YYYY-MM-DD}} | {{change}} |
| 1.0.0 | {{YYYY-MM-DD}} | Created |

Keep history immediately after the title and before technical content, newest first.

# Objective

Explain the specific purpose of this document in a few lines.

# Context

Include only context necessary to understand the subject. When software version, environment, platform, or information origin changes validity, record it here or in the relevant section. Do not create metadata merely for formality. Remove this section if objective already supplies enough context.

# Main content

Replace this heading with subject-specific headings. Prefer `## Validate NFS mount after reboot` over `## Validation`. Each section should remain understandable when retrieved independently.

> [!TIP]
> From here, use only sections appropriate to the document type. Do not create empty or generic sections merely to satisfy a template.

# See also

Use links only for useful relationships, and state the relationship when important.

Examples:
- Depends on Related document
- Diagnoses Related document
- Supersedes Related document

# Structures by type

## Concept
```text
Version history
Objective
Definition
Architecture / operation
Components
Relationships
Limitations
See also
```

## Procedure
```text
Version history
Objective
Prerequisites
Expected initial state
Procedure
Validation
Rollback / recovery
Risks
See also
```

## Troubleshooting
```text
Version history
Symptom
Impact
Probable causes
Diagnosis
Solution
Validation
Prevention
See also
```

## Reference
```text
Version history
Scope
Table / commands / syntax
Critical notes
See also
```

## Checklist
```text
Version history
Objective
Checklist
Expected result
Canonical procedure
```

## Decision
```text
Version history
Context
Problem
Decision
Alternatives considered
Rationale
Consequences
State
Related links
```

## Incident
```text
Version history
Date
Impact
Symptoms
Timeline
Root cause
Correction
Validation
Prevention
Updated documents
```

## Status
```text
Version history
Date
Scope
Current state
Blockers
Next steps
```

## Index
```text
Version history
Scope
Architecture
Reading order
Canonical sources
Procedures
Troubleshooting
References
Decisions
Incidents
```

## Standard
```text
Version history
Objective and scope
Normative rules
Validation criteria
See also
```

## Framework references

- [[01_Knowledge_Base_Engineering_Framework|Knowledge Base Engineering Framework]]
- [[02_Practical_Application_Guide|Practical Application Guide]]
