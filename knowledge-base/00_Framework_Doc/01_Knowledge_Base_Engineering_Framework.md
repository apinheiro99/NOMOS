---
title: Knowledge Base Engineering Framework
alias: KB Framework
version: 2.7.0
updated: 2026-12-05
status: active
doc_type: standard
domain: knowledge-management
authority: canonical
source_of_truth: true
rag:
  index: true
---

# Knowledge Base Engineering Framework

> [!NOTE]
> This directory is the **constitution of the Knowledge Base**. A human or agent that has never seen the KB must be able to read only `00_Framework_Doc` and understand how to analyze, create, reorganize, maintain, and index any KB domain without depending on another domain as an example.

## Applying this framework to multi-project engineering

This Knowledge Base may also be used as an **executable operational standard**: an agent must be able to apply engineering standards to a new project or audit an existing project without depending on previous conversations. In that use, the KB describes **the desired standard**, not merely a snapshot of the repository that hosts it.

For each standard, provide: **mandatory invariants**, applicability conditions, step-by-step procedure, real reusable code or source, variables/secrets to configure, acceptance tests, troubleshooting, and verified sources. Distinguish **standard**, **proven example**, **proposal not yet implemented**, and **transient state**. Agents must inspect the target project's code, CI, and infrastructure before adapting anything; never copy IPs, secrets, or topology blindly. Prefer KISS/YAGNI and record justified exceptions.

## Version history

| Version | Date | Change |
|---|---|---|
| 2.7.0 | 2026-12-05 | Domain indexes are created only when domain complexity justifies dedicated navigation |
| 2.6.0 | 2026-12-05 | Removed RAG metadata without a proven consumer and simplified the final template |
| 2.5.0 | 2026-12-05 | Minimum-context reading flow, numbering restricted to structure, 1.x legacy reduced to reference |
| 2.4.0 | 2026-12-05 | Explicit semantic relationships, context on demand, durable/transient separation, traceability to source |
| 2.3.0 | 2026-12-05 | Minimal mandatory frontmatter; optional fields only when useful |
| 2.2.0 | 2026-12-05 | Version history standardized newest-first |
| 2.1.0 | 2026-12-05 | Findability, contextual applicability, and retrieval validation improvements |
| 2.0.0 | 2026-12-05 | Full knowledge-engineering, governance, and RAG framework |
| 1.0-1.3 | 2025-11-02 to 2026-05-03 | Original structure/frontmatter/visual standard and universal 13-section model |

# 1. Mission of the Knowledge Base

The Knowledge Base is not a collection of Markdown files. It is a **versioned technical knowledge system**.

The framework exists so knowledge remains understandable by humans, navigable in Obsidian, reusable by agents, precisely retrievable by RAG, maintainable, explicit about authority/currentness/history, and resistant to duplication, ambiguity, and obsolescence.

> **Every important fact must have a logical home, a clear documentary function, and a known authority.**

# 2. Reading flow for humans and agents

Before changing a KB domain:

1. Read this canonical file.
2. Consult [[02_Practical_Application_Guide|Practical Application Guide]] only when practical guidance is needed.
3. Consult [[03_Standard_Document_Template|Standard Document Template]] only when creating or refactoring documents.
4. Inspect the target domain only as deeply as the change requires.
5. Identify relevant sources of truth, duplication, history, and sensitive content.
6. Only then modify.

Apply **minimum context first**. Do not load unrelated documentation. This framework must be enough to discover the standard without using another domain as an example.

# 3. Knowledge-engineering principles

## 3.1 Documentary SRP

Apply the Single Responsibility Principle to documentation. A document should have one primary responsibility. File size is not the main criterion; **responsibility is**.

Good responsibilities include architecture, a reproducible procedure, troubleshooting, command reference, incident, or architectural decision. Avoid mixing unrelated responsibilities without semantic separation.

## 3.2 Explicit source of truth

For each relevant subject, it must be possible to identify the document representing current truth.

> **Which document wins when two passages appear to answer the same question?**

The answer must be clear from metadata and organization.

## 3.3 Separate current knowledge from history

Old instructions must not compete with current instructions. Preserve useful history, but mark it historical, deprecated, or archived.

## 3.4 Controlled duplication

Functional duplication is acceptable when documents serve different roles: a procedure executes, a checklist summarizes, a reference concentrates syntax, troubleshooting recovers failures. Multiple independent versions of the same procedure are not acceptable.

## 3.5 Semantically self-contained sections

A section retrieved alone by RAG should remain understandable. Avoid phrases such as "run the command above", "this fixes it", or "as explained earlier". Name the system, object, and action locally.

## 3.6 Explicit navigation

Create a domain index only when the domain has enough content to require one. An index should show what exists, the principal source, reading order, need-based shortcuts, historical material, references, and troubleshooting.

## 3.7 KISS and YAGNI

Do not create unused metadata, empty subdirectories, excessive taxonomy, artificial documents, or abstractions without a real problem. Structure exists to improve maintenance, retrieval, and comprehension.

## 3.8 Explicit semantic relationships

Links should express useful relationships such as **depends on**, **configures**, **supersedes**, **diagnoses**, **implements**, **affects**, or **explains**. A link alone does not make a relationship factual.

## 3.9 Context on demand

The KB should allow a reader to start small: minimal map/index, relevant canonical document, then supporting/history/reference material only as needed.

## 3.10 Durable knowledge vs transient state

Permanent knowledge belongs in the KB. Conversation state, temporary progress, drafts, and current execution state do not become canonical documentation unless they produce durable learning. Consolidate durable learning into concept, procedure, troubleshooting, decision, or incident documents.

# 4. Mental model

```text
Knowledge Base
└── Domain
    ├── Index
    ├── Canonical knowledge
    ├── Operational knowledge
    ├── Decisions and history
    └── Supporting references
```

An index is a navigation map. Canonical knowledge contains current architecture, concepts, and procedures. Operational knowledge contains procedures, troubleshooting, checklists, and references. Decisions/incidents preserve why and what happened. Supporting references must not compete with primary documentation.

# 5. Frontmatter

Frontmatter must be **minimal and useful**.

```yaml
---
title: Full descriptive title
version: X.Y.Z
updated: YYYY-MM-DD
status: active | draft | review | deprecated | archived
doc_type: concept | procedure | troubleshooting | reference | checklist | decision | incident | status | index | standard
domain: primary-domain
authority: canonical | supporting | historical
source_of_truth: true | false
rag:
  index: true | false
---
```

Optional fields only when they have real value:

```yaml
alias: Short name
tags:
  - tag1
  - tag2
created: YYYY-MM-DD
supersedes: Previous_document.md
scope:
  - subject
```

Do not require `author`, `name`, `location`, `path`, `purpose`, or `function` by default.

# 6. Field meanings

- **title**: complete human-readable title.
- **version**: semantic document version.
- **updated**: date of the last meaningful change.
- **status**: active, draft, review, deprecated, or archived.
- **doc_type**: documentary function.
- **domain**: primary technical domain.
- **authority**: canonical, supporting, or historical.
- **source_of_truth**: marks the current operational source for its subject; use sparingly.
- **rag.index**: controls participation in retrieval. Pure navigation indexes normally do not need indexing.
- **scope**: short list of subjects actually covered.
- **alias/tags/created/supersedes**: optional when they improve navigation, search, or history.

# 7. Document types

- **concept** — What is it and how does it work?
- **procedure** — How do I do it reproducibly?
- **troubleshooting** — It failed; how do I diagnose and fix it?
- **reference** — What is the command, syntax, parameter, path, port, API, or value?
- **checklist** — What must I verify quickly?
- **decision** — Why was this choice made?
- **incident** — What happened and what was learned?
- **status** — What is the transient state now?
- **index** — How do I navigate this domain?
- **standard** — What rules govern other documents?

# 8. Authority hierarchy

When semantically similar documents coexist, trust in this order:

1. `canonical + source_of_truth: true`
2. `canonical`
3. `supporting`
4. `historical`

> **There must not be two active conflicting sources of truth for the same subject.**

When replacing a document: create/update the successor, validate completeness, deprecate/archive the old one, change its authority to historical, record the supersession relationship, and use `rag.index: false` when legacy content could confuse retrieval.

# 9. Recommended domain structure

```text
XX_Domain/
├── 00_Index_Domain.md
├── 01_Architecture/
├── 02_Diagnostics/
├── 03_Configuration/
├── 04_Operations/
├── 05_Troubleshooting/
├── 06_Reference/
├── 07_Decisions/
├── 08_Incidents/
└── 99_Archive/
```

This is not mandatory. Small domains should remain small. Semantics matter more than numbering.

# 10. Domain indexes

Use `00_Index_*.md` only when navigation is genuinely useful. Include, when applicable: domain description, scope, summarized tree, reading order, canonical-document map, need-based shortcuts, troubleshooting, references, decisions/incidents, and relevant history. The index guides; it does not replicate documents. Prefer `rag.index: false` for navigation-only indexes.

# 11. Internal structure by document type

The old universal 13-section model is legacy. New documents are type-oriented.

- **Concept**: Objective; Definition; Architecture/operation; Components; Relationships; Limitations; See also; History.
- **Procedure**: Objective; Prerequisites; Expected initial state; Procedure; Validation; Rollback/recovery; Risks; See also; History.
- **Troubleshooting**: Symptom; Impact; Probable cause; Diagnosis; Solution; Validation; Prevention; See also; History.
- **Reference**: Scope; Table/commands/syntax; Critical notes; Links; History.
- **Checklist**: Objective; Checklist; Expected result; Canonical procedure.
- **Decision**: Context; Problem; Decision; Alternatives; Rationale; Consequences; State; Related links.
- **Incident**: Date; Impact; Symptoms; Timeline if needed; Root cause; Correction; Validation; Prevention; Updated documents.
- **Status**: Date; Scope; Current state; Blockers; Next steps.
- **Index**: Scope; Architecture; Reading order; Canonical sources; Procedures; Troubleshooting; References; Decisions; Incidents.
- **Standard**: Objective/scope; Normative rules; Validation criteria; See also.

# 12. Writing for humans and RAG

Headings must carry meaning. Prefer "Validate NFS datastore remount after reboot" over "Validation". Each section should name its object/system. Do not rely on visual position to establish meaning. Keep one coherent idea per section. Split by responsibility, not merely by size. Use wikilinks for meaningful relationships.

# 13. Chunking for RAG

The preferred chunk boundary is the Markdown heading. A good chunk has a specific heading, clear subject, local context, enough content to answer a question, little dependence on previous sections, and no unrelated subjects. Do not impose arbitrary token/character sizes without evidence. After material reorganization, test real domain questions and verify that canonical sources rank first.

# 14. Duplication and competition in RAG

Retrieval degrades when several documents appear equally authoritative. Procedures execute; checklists summarize; references hold syntax; troubleshooting handles failures; incidents preserve past events; decisions preserve rationale. Compressed context must remain traceable to original evidence. Never copy an entire procedure into a checklist or reference.

# 15. Temporal knowledge

Classify time-sensitive information: current host state is `status`; a past outage is `incident`; current architecture is canonical `concept`; current procedure is `procedure + source_of_truth`. Do not mix transient state into permanent conceptual documents.

# 16. Architectural decisions

Important decisions must survive chats, tickets, and incidents. Use `decision` when context, alternatives, rationale, and consequences must be preserved so future readers can answer: **Why was this done this way?**

# 17. Incidents and operational learning

An incident is not just a log. When it reveals reusable knowledge: record the incident, update the canonical procedure/troubleshooting, record prevention, and link the documents. Retrieval should learn the current solution without depending on a historical incident.

# 18. Maintenance workflow

Before changing a domain: inventory files, identify authorities and overlaps, inspect sensitive content, and map relationships. During change: preserve unique knowledge, consolidate current truth, classify history, update links/indexes, and keep changes minimal. After change: validate frontmatter, links, authority, RAG behavior, source traceability, and real retrieval questions.

# 19. Legacy migration

Never delete first merely to clean up. Inventory, classify passages by responsibility, choose destinations, consolidate current truth, separate history, repair navigation, validate preservation, then archive/delete only what is proven redundant.

# 20. Security

Do not place passwords, tokens, private keys, secrets, or unnecessary sensitive material in indexable documentation. Document a sensitive artifact's purpose and logical location, not its secret contents.

# 21. Source traceability

A summary is not a new source of truth. Preserve a path back to the original code, configuration, test, official documentation, decision, or canonical KB document. Distinguish observed fact from inference.

# 22. Validation and retrieval quality

A documentation change is incomplete until it is checked as documentation and as retrieval material. Validate Markdown/frontmatter/links, then ask representative real questions. Canonical current documents should outrank indexes, summaries, and history.

# 23. Versioning

Use semantic versions for meaningful document evolution. Insert newest history entries at the top. Update `updated` only for meaningful content changes. Do not create "final-v2" duplicates.

# 24. Links and naming

Prefer stable descriptive filenames and Obsidian wikilinks. Rename only when the semantic identity changes or the current name materially harms discovery. Repair inbound links when renaming.

# 25. Visual conventions

Use headings for hierarchy, numbered lists for sequences, bullets for enumeration, tables when comparison helps, `NOTE` for context, `TIP` for recommendations, `WARNING` for risk, and language-tagged code blocks. Visual style never replaces textual precision.

# 26. Domain quality criteria

A well-structured domain lets a newcomer answer without external context:

1. What is this system?
2. How is it organized?
3. Where is current truth?
4. How are primary operations executed?
5. How are failures diagnosed?
6. Where are commands and syntax?
7. Why were important decisions made?
8. What is current versus historical?
9. What should RAG prioritize?
10. What must not be indexed?

# 27. Agent operating rule

An agent working on the KB must read before writing; identify the user/task/question served; never invent undocumented facts; preserve useful information; never delete legacy before validating migration; avoid unnecessary architecture; never turn a summary into a source of truth; record authority; make semantic relationships explicit; use minimum context first; preserve traceability; validate after changes; record version/environment/source in text when it changes meaning; and treat this framework as the canonical contract.

If an old domain conflicts with this framework, migrate it gradually while preserving correct technical knowledge.

# 28. Final rule

The KB must quickly answer:

> **Where is current truth?**

> **How do I execute or diagnose this?**

> **Why was it decided this way?**

If the structure does not help answer those questions, simplify or refactor it.

## See also

- [[02_Practical_Application_Guide|Practical Application Guide]]
- [[03_Standard_Document_Template|Standard Document Template]]
