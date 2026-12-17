---
type: description
id: story-description
name: Story description
version: 1.0.0
---

## Author instructions

- Establish the stakeholder, desired outcome and value before defining scope. Inspect relevant existing behavior and cards; consult RAG and authoritative external sources when relevant.
- Keep the Story coherent and small enough to deliver as a meaningful increment. Resolve blocking scope decisions with the Product Owner.
- Define observable acceptance outcomes, not implementation steps or Task-level test plans. Include relevant failure paths and quality constraints.
- Identify real dependencies and avoid speculative requirements or duplication.
- Follow each section requirement. Submit only the contract headings and their content, in the declared order, using compact bold Markdown. Do not submit instructions, metadata or boundary markers.

## Description contract

Requirement metadata: `required` = present, nonblank, not the literal None; `required_allow_none` = present, nonblank, literal None permitted; `optional` = may be absent, but must be nonblank if supplied. NOMOS validates structure only, not semantic quality. All sections in this version must be present.

<!-- NOMOS:CONTRACT:BEGIN -->
**Goal**
<!-- NOMOS:REQUIREMENT: required -->
Describe the desired outcome, who benefits and why it matters. Use As a / I want / So that when useful, including for internal engineering stakeholders.

**Context**
<!-- NOMOS:REQUIREMENT: required -->
Summarize the relevant current situation and motivation. Include only information needed to understand the Story.

**Scope**
<!-- NOMOS:REQUIREMENT: required -->
Define the smallest coherent outcome to deliver, including relevant boundaries and exclusions. Leave implementation steps to Tasks.

**Acceptance Criteria**
<!-- NOMOS:REQUIREMENT: required -->
List observable, testable outcomes that demonstrate the Story meets its goal. Include relevant failure paths and quality constraints. Use simple bullets; use Given / When / Then when it improves clarity.

**Dependencies**
<!-- NOMOS:REQUIREMENT: required_allow_none -->
Identify prerequisite Stories or external blockers, or write None.

<!-- NOMOS:CONTRACT:END -->
