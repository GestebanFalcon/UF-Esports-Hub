# Match route integration

The router in `index.ts` is mounted at `/api/matches` in `backend/src/app.ts`. The PostgreSQL implementation lives in `store.ts`, following the team router/store pattern. Scheduling reuses the PBI-13 implementation; result replacement and clearing use the same authentication, ownership, and persistence rules.

[Shared match conventions](../../../../shared/docs/matches.md) are the source of truth for contracts, field limits, lifecycle, calendar windows, and permissions. Public response fields come only from `toMatch` and the shared response schemas. The frontend can schedule matches, edit scheduling details, and enter, correct, or clear scores through these routes.

## Mounted endpoints

| Method | Path | Success |
| --- | --- | --- |
| GET | `/api/matches?from=ISO_UTC&to=ISO_UTC[&teamId=UUID]` | 200 `{ matches: Match[] }` |
| GET | `/api/matches/:id` | 200 `Match` |
| POST | `/api/matches` | 201 `Match` with `Location` |
| PATCH | `/api/matches/:id` | 200 `Match` |
| DELETE | `/api/matches/:id` | 204 without a body |
| PUT | `/api/matches/:id/result` | 200 completed `Match` |
| DELETE | `/api/matches/:id/result` | 200 scheduled `Match` with null result |

All routes verify the Bearer JWT and reload the account's current stored role. Writes require manager access and current ownership of the referenced team. Missing and unowned resources return the same 404 before any lifecycle conflict is revealed. Role downgrades apply to subsequent requests even when the JWT remains valid.

## Persistence and concurrency

Creation locks the owned team row until insertion commits. Other mutations lock the owned team and match rows in a transaction, then apply a database statement scoped to the match ID, current ownership, and allowed saved status. These locks protect against ownership changes, team deletion, and conflicting scheduling/result mutations while classifying missing resources versus lifecycle conflicts.

Result replacement updates both scores and completed status together. Clearing updates both scores to null and status to scheduled together. Invalid lifecycle transitions return 409 without changing data. PostgreSQL constraints independently enforce valid statuses and score pairs.

## Migration and verification

Migration `0005_match_schemas` follows the existing `0004_user_roles` migration. The role migration and its metadata are preserved. Apply pending migrations with `bun run db:migrate` before starting the backend; see the shared conventions for environments that already applied the original branch's match migration.

`tests/match-api.test.ts` exercises signed JWTs, real persistence, authorization, scheduling, results, lifecycle transitions, and concurrent cancellation/scoring against a disposable PGlite database. `tests/match-app.test.ts` verifies application mounting and generic errors. `tests/match-migration.test.ts` verifies constraints, repeated migration, and preservation of existing roles, accounts, profiles, teams, and memberships. These tests do not use the configured development database. PGlite serializes transactions; simultaneous requests check lifecycle outcomes but do not replace PostgreSQL row-lock testing across multiple connections.

Run `bun run test`, `bun run typecheck`, and `bun run build` from each of shared, backend, and frontend after rebuilding shared and refreshing its local dependency copies.
