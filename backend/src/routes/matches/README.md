# PBI-13 — Match scheduling routes (#35)

## Integration

This branch is based on the latest `dev` authentication/role/team implementation and ports the approved PBI-11 (#33) match contract from `matches`. There was already a `0004_user_roles` migration on `dev`, so the PBI-11 match migration has been rebased as `0005_match_schemas` with a combined snapshot preserving the user-role enum. **Do not apply migrations to the team's shared PostgreSQL database until the migration history has been checked against that environment.** Run the migration tests against disposable PGlite first.

All match routes are mounted under `/api/matches` in `backend/src/app.ts`, use the established Bearer JWT `requireAuth` middleware, and reload the account's current role from PostgreSQL on each request. Managers may mutate matches only for teams whose `manager_id` currently matches their JWT identity. Admin and player roles do not bypass this restriction. All authenticated users may read calendar and match details; `notes` and `location` are public to authenticated readers.

## Endpoints

| Method | Path | Result |
| --- | --- | --- |
| GET | `/api/matches?from=ISO_UTC&to=ISO_UTC[&teamId=UUID]` | 200 `{matches: Match[]}` |
| GET | `/api/matches/:id` | 200 `Match` |
| POST | `/api/matches` | 201 `Match` and `Location` |
| PATCH | `/api/matches/:id` | 200 `Match` |
| DELETE | `/api/matches/:id` | 204 with no response body |

Calendar windows are [from, to) and limited to 93 elapsed days, with results ordered by `scheduledAt` and then `id`. No implicit time window is used. GET list and detail expose the public serializer only, never database internals. Shared schemas are exported by `@uf-esports-hub/shared` and reject unexpected write fields.

POST requires explicit teamId, opponent, UTC scheduledAt, location and notes, and creates a `scheduled` fixture with no score. PATCH allows only opponent, scheduledAt, location, notes and status `scheduled` or `cancelled`; PATCH cannot change the team, owner, scores, or complete a match. DELETE removes only a scheduled/cancelled fixture. Completed matches require their results to be cleared first through the future `/api/matches/:id/result` endpoints (PBI-14/#36), which are **not implemented here**.

## Security, concurrency, errors

- JWT userId comes from `requireAuth`; the manager role is read again from the database.
- POST locks an owned team row within a transaction before inserting; absent/unowned teams both produce 404.
- PATCH and DELETE are single conditional DB mutations scoped by match ID, currently owned team IDs, and allowed saved status. They cannot mutate another manager's match by guessing the match ID.
- An existing completed owned match produces 409; missing or unowned match produces 404 without exposing ownership. A concurrent change may produce a 404 rather than the more-specific 409 if no owned completed record remains when state is rechecked.
- Invalid body/query/path produces 400; missing/expired token or deleted account 401; non-manager writes 403; missing/unowned 404; completed lifecycle conflict 409; unexpected DB failure 500.
- Match status/result consistency, FK relationships and score constraints are enforced by PostgreSQL, not only TypeScript. There is no roster management, result editing, deletion of completed results, or admin override in this PBI.

## Checks

Added `backend/tests/match-api.test.ts` using signed JWTs and disposable PGlite database; tests exercise create, list with calendar bounds, detail, edit, delete, role changes, ownership, validation and lifecycle conflicts. Adopted `shared/tests/match.test.ts` from PBI-11.

Run on your Windows machine with dependencies installed:

```powershell
cd shared
bun install
bun run test
bun run typecheck
bun run build
cd ../backend
bun install
bun run test
bun run typecheck
bun run build
```

**These tests and builds have not been executed in the GitHub editing environment.** Do not mark integration verification complete until they pass, including the full migration chain on a disposable database and a manual test against a separate development PostgreSQL database. Existing shared/team/user data must remain intact after applying the new migration. Do not paste or commit the EnvShare DATABASE_URL.
