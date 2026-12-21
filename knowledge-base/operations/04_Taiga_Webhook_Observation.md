---
title: NOMOS Taiga Webhook Observation
version: 1.0.0
updated: 2026-12-19
status: active
doc_type: concept
domain: nomos-operations
authority: canonical
source_of_truth: true
rag:
  index: true
---

# NOMOS Taiga Webhook Observation

## Purpose

Define what the Taiga webhook proves and, equally important, what it does not prove.

## Authority

The webhook is an **observational input for external Taiga changes**, not a second workflow authority. After an external event, NOMOS must re-read live state before making a governance decision.

## Receiver contract

The receiver is `POST /taiga-webhook`, JSON up to 1 MiB. It persists under the absolute path configured by `NOMOS_WEBHOOK_DIR`; without that configuration it returns 503.

Persistent classes:

- `raw/<timestamp>-<uuid>.json` — exact delivered body; HTTP 204 only after persistence.
- `events/<sha256>.json` — normalized known event, deduplicated.
- `unknown/<sha256>.json` — unrecognized payload retained for review.

Logs contain metadata, not payload content.

## What constitutes proof

Register the webhook on a real Taiga project, mutate a test Task, and confirm both a new raw delivery and normalized event. This proves reception/persistence/normalization. It **does not by itself prove wake-up or autonomous orchestration**.

## Non-Taiga payloads

The endpoint may accept and persist an unknown payload, but that does not make the payload semantically integrated. A successful HTTP response is not evidence of a supported event model.

## Security

Do not treat a temporary unauthenticated webhook experiment as a production integration. Network egress allowances and global GitLab/Taiga settings must be reviewed separately after experiments.

## GitLab webhook experiment — historical evidence

A temporary GitLab pipeline-event webhook was deliberately pointed at the Taiga webhook receiver during dogfood. The receiver returned HTTP 204 and persisted the body under `raw/`; because the payload was not Taiga-shaped, it was classified under `unknown/`. This proved only generic HTTP reception/persistence behavior. It **did not prove GitLab semantic integration** and must not be used as a production GitLab integration pattern.

The experiment also showed that self-managed GitLab local-network webhook delivery may be blocked by outbound-request security policy. Any future GitLab webhook integration must use its own authenticated, typed contract and must review network policy explicitly rather than reusing `/taiga-webhook`.
