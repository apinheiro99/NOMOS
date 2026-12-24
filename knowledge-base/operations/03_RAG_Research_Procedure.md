---
title: NOMOS RAG Research Procedure
version: 1.1.0
updated: 2026-12-23
status: active
doc_type: procedure
domain: nomos-operations
authority: canonical
source_of_truth: true
rag:
  index: true
---

# NOMOS RAG Research Procedure

## Objective

Use the project RAG as engineering evidence without confusing literature with NOMOS runtime truth.

## Query contract

- Formulate technical queries in **English**.
- Ask a complete conceptual question containing the **problem, expected behavior, and technical constraint**.
- Do not search primarily by internal Task IDs or isolated keywords; translate the Task into searchable engineering concepts.
- Use global search rather than restricting collections unless a task explicitly requires a narrower corpus.
- Prefer improving query quality before changing ranking/retrieval configuration.
- Use `top_k=10` as the normal operational starting point; adaptive retrieval may return fewer results.

Example:

`How should TDD verify asynchronous retry, bounded backoff and idempotency using deterministic time without flaky sleeps?`

## Mandatory research gates

GPT performs 15-20 distinct English RAG queries without collection filters and relevant external web research for each Implementation Blueprint and independent implementation validation. Cover architecture, contracts, test design, failure modes, code quality, single ownership, KISS and YAGNI. Record material findings and any unavailable source honestly. Do not delegate this research to Claude Code.

## Evidence rule

RAG provides engineering literature and rationale. NOMOS source code, active WorkflowVersion, live Taiga state, tests, and CI provide project-specific truth. Do not let a generic RAG recommendation override an explicit NOMOS contract.

## Recording findings

Record only findings that materially affect the plan, test strategy, risk, or decision. Preserve enough source identity to verify the claim. Do not dump search transcripts into canonical documentation.

## See also

- [[02_Canonical_Delivery_Loop|Canonical delivery loop]]
- [[../workflow/02_Handoff_and_Validation_Gates|Handoff and validation gates]]
