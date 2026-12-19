---
title: Practical Application Guide for the Knowledge Base Framework
alias: Application Guide
version: 2.7.0
updated: 2026-12-05
status: active
doc_type: standard
domain: knowledge-management
authority: canonical
source_of_truth: false
rag:
  index: true
---

# Practical Application Guide for the Knowledge Base Framework

> [!NOTE]
> This guide explains **how to execute** the rules defined in [[01_Knowledge_Base_Engineering_Framework|Knowledge Base Engineering Framework]]. When creating a document, also use [[03_Standard_Document_Template|Standard Document Template]].

## Version history

| Version | Date | Change |
|---|---|---|
| 2.7.0 | 2026-12-05 | Indexes conditional on real domain complexity |
| 2.6.0 | 2026-12-05 | Removed unused RAG metadata and simplified the framework |
| 2.5.0 | 2026-12-05 | Lean reading flow and coherent naming |
| 2.4.0 | 2026-12-05 | Semantic relationships, context on demand, source traceability |
| 2.3.0 | 2026-12-05 | Minimal mandatory frontmatter |
| 2.2.0 | 2026-12-05 | Newest-first version history |
| 2.1.0 | 2026-12-05 | Findability and retrieval refinements |
| 2.0.0 | 2026-12-05 | Reorganized around documentary function, authority, maintenance, and RAG |
| 1.0-1.3 | 2025-11-02 to 2026-05-03 | Original universal 13-section model |

# 1. Before creating any document

Answer:

1. Who will use this information, and for what question/task?
2. What problem does this document solve?
3. Does an existing document already solve it?
4. What is its `doc_type`?
5. Is it current truth, supporting material, or history?
6. Should RAG retrieve it?
7. Is it a source of truth or supporting material?

If unclear, classify before writing.

# 2. Choose the document type

| Need | doc_type |
|---|---|
| Explain what something is/how it works | `concept` |
| Teach reproducible execution | `procedure` |
| Diagnose/fix a failure | `troubleshooting` |
| Look up command/value/syntax | `reference` |
| Quick verification | `checklist` |
| Preserve rationale | `decision` |
| Preserve a real event | `incident` |
| Record temporary state | `status` |
| Navigate a domain | `index` |
| Define global rules | `standard` |

# 3. Choose authority

Use `canonical` for authoritative knowledge, `supporting` for auxiliary/summary material, and `historical` for preserved past. Use `source_of_truth: true` only for the current operational reference of that subject.

# 4. Write for humans and RAG simultaneously

Good sections are locally complete: name the system/object, action, command, and expected result. Avoid generic headings and references such as "above". When linking, state the relationship explicitly: depends on, diagnoses, supersedes, implements, explains.

# 5. Headings

Avoid `## Problem`, `## Solution`, `## Validation`. Prefer headings such as `## Diagnose missing NFS datastore after reboot` and `## Validate automatic NFS remount after ESXi restart`.

# 6. Concept documents

Recommended: Objective; Definition; Architecture; Components; How it works; Relationships; Limitations; See also; Version history. A concept explains; it should not become a giant operational procedure.

# 7. Procedure documents

Recommended: Objective; Prerequisites; Expected initial state; Procedure; Validation; Rollback/recovery; Risks; See also; Version history. Use numbered steps, nearby commands, explicit expected results, validation, and rollback where impact is possible.

# 8. Troubleshooting documents

Recommended: Symptom; Impact; Probable causes; Diagnosis; Solution; Validation; Prevention; See also. Do not turn troubleshooting into chat history.

# 9. Reference documents

Keep references fast: commands, parameters, paths, ports, APIs, tables, codes. Link to concepts/procedures for rationale.

# 10. Checklist documents

Keep them short and actionable. A checklist never replaces its canonical procedure.

# 11. Decision documents

Record context, problem, decision, alternatives, rationale, consequences, and state. Do not bury a decision inside an incident or procedure.

# 12. Incident documents

Record date, impact, symptoms, root cause, correction, validation, prevention, and canonical documents updated as a consequence. The incident preserves the event; reusable solutions belong in current canonical documents.

# 13. Status documents

Status is transient: date, scope, state, blockers, next steps. It normally has low RAG priority and should not become permanent truth.

# 14. Domain indexes

Create an index only when the domain is complex enough. Suggested sections: Scope; Architecture; Reading order; Canonical sources; Procedures; Troubleshooting; References; Decisions; Incidents; History. Do not copy full content into the index.

# 15. Legacy framework

The universal 13-section 1.x format is legacy. Preserve useful knowledge during migration but reorganize it by current document types.

# 16. Frontmatter in practice

Start with the mandatory minimum: `title`, `version`, `updated`, `status`, `doc_type`, `domain`, `authority`, `source_of_truth`, and `rag.index`. Add optional metadata only when it improves search, navigation, history, or governance.

Use `rag.index: false` for secrets, backups, temporary files, conflicting history, semantically useless artifacts, and pure navigation indexes. Do not invent weights/priorities unless the real retrieval pipeline consumes them.

# 17. Tags

Use a few stable tags. Tags do not replace domain, document type, or descriptive headings.

# 18. Links

Prefer wikilinks: `Document` and `Document#Section`. Link only when the relationship is useful.

# 19. Updating an existing document

Open the canonical source, confirm it remains correct, update content, update `updated`, bump the semantic version, add the newest history entry at the top, and review links/supporting material. Do not create duplicate "final" files.

# 20. Reorganizing legacy

Inventory first. Read large files, identify overlap, unique content, sensitive files, and relationships. Then classify by responsibility, choose destinations, consolidate current truth, separate history, repair navigation, validate preservation, and archive only what is redundant.

# 21. Temporal content

Ask whether the statement will still be true in six months. If not, it may be status/incident material or belong outside a permanent concept.

# 22. Security

Never place passwords, tokens, private keys, secrets, credentials, or unnecessary sensitive material in indexable documents. Document function and logical location instead of secret content.

# 23. Visual standard

Clarity over brevity; numbered lists for procedures; bullets for open lists; tables for real comparisons; language-tagged code; NOTE/TIP/WARNING only when useful; emojis sparingly.

# 24. Document-ready checklist

- [ ] primary responsibility is clear
- [ ] frontmatter is valid
- [ ] document type and authority are correct
- [ ] source-of-truth status is correct
- [ ] headings are specific
- [ ] sections make sense in isolation
- [ ] links express useful relationships
- [ ] validation exists when applicable
- [ ] version/date are current
- [ ] no conflicting duplication exists
- [ ] no indexable secrets exist
- [ ] RAG behavior is intentional
- [ ] compressed content remains traceable to original evidence
- [ ] version/environment/source are stated in text when they change meaning

# 25. Domain-ready checklist

- [ ] navigation is current and minimal
- [ ] sources of truth are identifiable
- [ ] duplication is controlled
- [ ] legacy is classified
- [ ] historical documents do not compete with current ones
- [ ] links work
- [ ] no important knowledge was lost
- [ ] sections are suitable for heading-based chunking
- [ ] indexing security was reviewed
- [ ] real retrieval questions return canonical sources first

# 26. Final practical rule

> **If I open a new chat tomorrow and give the agent only this domain, will it understand what is true, how to act, and where to look?**

If not, the document or structure is not ready.

## See also

- [[01_Knowledge_Base_Engineering_Framework|Knowledge Base Engineering Framework]]
- [[03_Standard_Document_Template|Standard Document Template]]
