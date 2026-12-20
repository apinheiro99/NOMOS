# Test standard

1. **Red first.** Write the failing test and see it fail before the code. A bug starts with the test that shows it.
2. **A name is a behaviour** ("who or what: outcome"). One behaviour per test, one behaviour family per file.
3. **Set up through one builder or fake**, in `packages/server/tests/support`. Do not copy a literal or a helper into a second file.
4. **Lowest level that gives confidence.** Rules in `@nomos/shared`, without I/O. Use cases with a real PostgreSQL and the fake Taiga. A browser only for journeys and layout. Staging for what only the real system can show.
5. **A fake has a contract test** that also runs against the real thing (`taiga-contract.test.ts`; `packages/ui/tests/api-contract.ts`).
6. **Deterministic.** No sleeps, no retries, no dependence on order, clock or locale.
7. **Browser selectors by role and label**, never by CSS class.
8. **Before changing untested code**, write a test of what it does now.

What is covered, and what is not, is in [test-matrix.md](test-matrix.md). Keep it true in the same change as the test.

## Running

Server tests need a database, or they are skipped: set `DATABASE_URL` and check that the summary says `skipped 0`.

```sh
npm run build && npm run typecheck && npm run lint
DATABASE_URL=postgres://user:password@localhost:5432/nomos npm test
```
