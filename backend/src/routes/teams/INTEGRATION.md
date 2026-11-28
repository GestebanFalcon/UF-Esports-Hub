# Team API integration

The router is mounted at `teamPaths.list` (`/api/teams`) in `backend/src/app.ts`. It uses the existing `requireAuth` Bearer middleware, the canonical shared contracts in `shared/src/team.ts`, and the PostgreSQL store in `store.ts`. Apply the existing migrations before using the endpoints; no new migration is required by this integration.

## Routes

| Method | Path | Response |
| --- | --- | --- |
| GET | `/api/teams` | 200 `{ teams: TeamResponse[] }` |
| GET | `/api/teams/:id` | 200 `TeamResponse`; 404 if absent |
| POST | `/api/teams` | 201 `TeamResponse` and `Location: teamPaths.detail(id)` |
| PATCH | `/api/teams/:id` | 200 `TeamResponse`; 404 if absent or not owned |

List/detail require a verified session for an existing account. Creation requires a current manager role. Updates require both manager access and ownership. Admin accounts have no write override. Roster routes remain reserved and are not mounted.

## Remaining role dependency

`TeamStore.findIdentity(userId)` receives only the UUID from `requireAuth`, checks that the account exists, and returns its trusted identity. The production implementation currently returns `role: null` because stored roles are not integrated. This permits authenticated reads and denies all POST/PATCH requests with 403. The frontend creation form stays disabled for the same reason.

Role integration must replace that null value with a current role read from trusted server data. Never derive roles from request bodies, headers, team ownership, or frontend state. Tests supply a server-side fixture lookup to exercise manager/player/admin behavior; that fixture is not mounted in the application. A deleted account returns 401 even if its JWT is still valid.

## Persistence and validation

`createTeamStore()` supports PostgreSQL and disposable PGlite tests. It serializes rows through `toTeam`, preserving saved text and excluding timestamps and account data. Updates apply `WHERE id = teamId AND manager_id = verifiedUserId` atomically. The store maps only the `teams_game_name_unique` constraint to `TeamConflictError`, which the router converts to a generic 409 on creation or update.

UUIDs, strict write bodies, field limits, response envelopes, and errors use the canonical shared contracts. Missing and non-owned updates have the same 404 body. Unexpected failures return generic 500 errors without database details. See [team conventions](../../../../shared/docs/teams.md) for the data model and complete access rules.

## Verification

Run `bun run test`, `bun run typecheck`, and `bun run build` from `backend`. Tests use Node's runner, real signed JWTs, loopback HTTP servers, and disposable PostgreSQL through PGlite. They verify route mounting, role denial, public responses, persistence, ownership, uniqueness conflicts, and validation without connecting to the configured development database.
