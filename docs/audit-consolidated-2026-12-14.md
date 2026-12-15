# NOMOS — Consolidated Audit Decision — 2026-12-14

## Decision

The architecture is sound. Do not redesign NOMOS.

The first automatic GPT↔Claude dogfood is not approved yet. The blocking path is small and concrete:

1. actor authorization must be enforced for the pilot transitions;
2. admission must fail closed for critical governed mutations;
3. transition settlement and notification pointer must be durably coupled;
4. recovery must never claim success from status alone;
5. real GPT/Claude wake must survive duplicate delivery and restart;
6. one WIP=1 Task must prove the full loop.

Webhook is observational for external Taiga changes and is not a blocker for the internal loop.

## Evidence status

Integrated and closed:
- #66 transport-bound identity;
- #67 production-safe webhook capture;
- #69 WorkflowVersion as the default workflow authority.

Pipeline #1201 was reported green after the consolidated merge.

## Confirmed blockers

### A1 — Actor authorization
Identity, owner and receiver are not authorization by themselves. The pilot must enforce the actor allowed on each transition and remove unnecessary administrator power from the executor.

### A2 — Critical admission
Unknown or incomplete mutation declarations cannot be treated as safe when they can affect governed properties. Close only the pilot-critical mutation surface first; do not build universal field ACLs.

### A3 — Durable handoff
A confirmed transition must not permanently exist without its notification pointer. Journal settlement, audit evidence and notification creation must be locally atomic or deterministically repairable and deduplicated by execution/destination.

### A4 — Conservative recovery
Status-only readback is insufficient proof. Relevant postconditions must be proven; ambiguity stays UNCERTAIN. Never blind-retry a mutation.

### A5 — Real wake and resume
Claude Code and ChatGPT must receive the correct project/actor wake, re-read authoritative state before acting, avoid concurrent execution of the same round after duplicate wake, and rediscover live assigned work after restart even when a notification was already read.

## Next sequence

1. Enforce actor authority + critical admission.
2. Safe transition settlement and durable notification handoff.
3. Real agent wake, duplicate suppression and restart resume.
4. First recoverable WIP=1 GPT↔Claude dogfood.
5. Harden replay, timeout, policy locking and release ordering using dogfood.

## Explicitly not now

Do not add Kafka/RabbitMQ/Redis/event bus, generic saga/outbox, exactly-once external semantics, distributed locks, a second workflow/state store, generic CRUD framework, broad Connector rewrite, mass deletion of unused tools, full packages/git/client implementation, or speculative UI.

## Operational rule

For the first pilot: WIP=1, integration batch=1, policy frozen, no direct Taiga administration during the run, and stop on UNCERTAIN rather than guessing or retrying.
