# NOMOS Engineering Reference

This is the only supporting engineering document beside `architecture.md`. It contains durable testing rules and the current executable coverage map. Temporary investigations, audits, evaluations, and working notes do not belong in `docs/`.

## Test standard

1. **Red first.** Write the failing test and see it fail before the code. A bug starts with the test that shows it.
2. **A name is a behaviour.** Use "who or what: outcome". One behaviour per test, one behaviour family per file.
3. **Set up through one builder or fake** in `packages/server/tests/support`. Do not duplicate literals or helpers.
4. **Use the lowest level that gives confidence.** Rules belong in `@nomos/shared` without I/O; use cases use PostgreSQL and the fake Taiga; browsers prove journeys/layout; staging proves real boundaries.
5. **A fake has a contract test** that also runs against the real boundary where supported.
6. **Deterministic.** No sleeps, arbitrary retries, order dependence, wall-clock dependence, or locale dependence.
7. **Browser selectors use role and label**, never CSS classes.
8. **Before changing untested behaviour**, first capture the current behaviour in a test.

Server tests require `DATABASE_URL`; a green run with skipped database tests is not full proof.

## Test layers

- **Shared:** pure workflow, description, policy, and transition rules.
- **Server:** use cases, persistence, admission, execution, notifications, and Connector behaviour with controlled doubles/real PostgreSQL.
- **UI:** screens and browser journeys against controlled APIs.
- **Staging:** real disposable NOMOS + Taiga integration through UI and MCP. Only staging is end-to-end proof of external boundaries.
- **Rehearsal/release:** packaging and release invariants.

## Current staging coverage

The permanent staging suite is `npm run test:staging`, backed by `tests/staging/`.

It currently proves the core project/bootstrap path, workflow draft/publish/activation, actors, governed Task/Story transitions, description contracts, assignment restrictions, artifacts, WIP selection, and representative allowed/refused workflow paths against a disposable Taiga.

Known E2E gaps are tracked as live work in Taiga rather than duplicated here. In particular, do not infer full E2E coverage merely because server/unit tests exist for notifications, wake delivery, webhook handling, recovery, rollback, or restore. Read the current staging suite and live cards before making a coverage claim.

## Contract boundaries

- `packages/server/tests/taiga-contract.test.ts` defines assumptions NOMOS makes about Taiga. The real-Taiga side requires its explicit environment and must not be assumed from the fake run.
- `packages/ui/tests/api-contract.ts` protects the UI/server API contract.
- `tests/staging/mcp.ts` proves MCP behaviour against the disposable integrated stack.
- `tests/staging/ui.spec.ts` proves critical browser journeys; browser coverage should remain selective rather than duplicate the MCP matrix.

## Commands

```sh
npm run build
npm run typecheck
npm run lint
DATABASE_URL=postgres://user:password@localhost:5432/nomos npm test
npm run test:staging
npm run test:rehearsal
```

Never point staging tests at production Taiga.

## Documentation rule

`docs/architecture.md` is the canonical architecture document. This file is the supporting engineering/test reference. Everything else that is temporary belongs outside `docs/`; durable operational procedures belong in `knowledge-base/`.
