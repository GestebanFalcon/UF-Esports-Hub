# UF Esports Hub backend

Express + TypeScript API with Drizzle ORM and PostgreSQL. Dependencies are managed with Bun; Node.js 22+ runs the built server.

Follow the repository's [code conventions](../CONTRIBUTING.md), including [backend and database guidance](../CONTRIBUTING.md#backend-and-database).

## Setup

```sh
cd ../shared
bun install
bun run build
cd ../backend
bun install
cp .env.example .env
bun run dev
```

Set `DATABASE_URL` in `.env` to your PostgreSQL connection string and create the database before applying migrations. Set `JWT_SECRET` to a random secret generated with `openssl rand -hex 32`; the server refuses to start without a secret of at least 32 bytes. `JWT_EXPIRES_IN_SECONDS` defaults to 900 (15 minutes) and accepts integers from 1 to 86400. `PORT` defaults to 3001. `GET /health` returns `{ "status": "ok" }` and only checks the API process, not the database connection.

## Migrations

The initial migration is checked into `drizzle/` and is ready to apply:

```sh
bun run db:migrate
```

After changing `src/db/schema.ts`, run `bun run db:generate`, review the generated SQL, then run `bun run db:migrate`. Generation does not require a running database. Migration commands follow the [Drizzle migration workflow](https://orm.drizzle.team/docs/drizzle-kit-migrate).

`users` contains UUID `id`, required `username`, `email`, and `hashedPassword`, plus a required role (player by default) and timestamps. Username and email have case-insensitive unique indexes. Hash passwords in the authentication layer before inserting; the schema does not perform hashing. `updatedAt` is automatically refreshed by Drizzle updates; raw SQL writers must update it explicitly.

`player_profiles` stores at most one profile per user. Its `user_id` is both the primary key and a cascading foreign key to `users.id`, so profile ownership cannot be reassigned. `display_name` is required (1–40 characters); `favorite_game` (0–60) and `bio` (0–500) are nullable. All three are public profile fields. Email, role, password hashes, and account timestamps remain in `users` and are excluded from public profile serialization. Profile update contracts accept only display name, favorite game, and bio; unknown and account fields are rejected. Credentials stay in the separate authentication contract.

Apply all migrations before starting the updated app. `0001_open_leader` creates the profile table; `0002_backfill_player_profiles` initializes missing profiles for existing users while preserving saved profiles. New registrations create the user and profile together in a transaction. Initial display names come from usernames, shortened to fit the shared limit; favorite game and bio start as null.

## Teams (PBI 7)

`teams` stores UUID identity, name, game, description, owner UUID (`manager_id`), and timestamps. `team_memberships` links teams to users with a composite primary key that prevents duplicate roster entries. Migration `0003_team_schemas` adds these tables. The development fixture is `seeds/teams.sql` and is optional after migration.

See [team data and API conventions](../shared/docs/teams.md) for field limits, uniqueness/deletion rules, shared contracts, fixture usage, and `/api/teams` routes. The list, detail, create, and update endpoints are mounted with JWT verification and PostgreSQL persistence. The identity lookup reads the current stored role on each request. Existing accounts can read teams; only managers can create teams or update their own teams. Admins have no team-write override. See [team route integration](src/routes/teams/INTEGRATION.md). Ownership remains independent of global roles. Backend tests run the migrations and relational checks on disposable in-memory PostgreSQL through the test-only PGlite dependency.

## Roles and development data

Migration `0004_user_roles` gives existing and new accounts the player role without replacing saved data. After applying migrations, use `bun run db:seed` for optional team fixtures. Register a real development account and explicitly grant manager access with `bun run users:set-role --user-id <UUID> --role manager`. Reload the frontend after a role change. Both development commands are disabled when `NODE_ENV=production`.

See [role and seed conventions](../shared/docs/roles.md) for upgrade preservation, explicit grants, seeded disabled accounts, and production considerations.

## Matches (PBI 11)

`matches` links one team to a named opponent and stores scheduling fields, status, and a nullable score pair. Completed matches require both scores; scheduled and cancelled matches forbid scores. Migration `0005_match_schemas` adds the table, calendar indexes, and database checks after `0004_user_roles`. A referenced team cannot be deleted until its matches are explicitly removed. Ownership follows the team's current manager.

See [match data and API conventions](../shared/docs/matches.md) for the single-table decision, shared contracts, lifecycle, calendar windows, permissions, and routes. Authenticated calendar/detail reads, match creation/editing/deletion, and result replacement/clearing are mounted at `/api/matches`; see [match route integration](src/routes/matches/README.md). Writes require the current stored manager role and ownership of the match's team. Migration and HTTP persistence tests use disposable PGlite databases and do not touch the configured development database.

## Tournaments (PBI 15)

The [tournament API handoff](docs/tournaments.md) defines the planned routes for PBI #42.

## Checks and production

```sh
bun run typecheck
bun run test
bun run build
bun run start
```

Import `db` from `src/db/index.ts` for database queries. Authentication routes live in `src/routes/auth/`: `index.ts` defines the router mounted at `/api/auth`, and `register.ts` handles `POST /api/auth/register`. Keep application middleware and router mounting in `src/app.ts`.

Shared validation and types come from `@uf-esports-hub/shared`: use `UserRecord` for database rows and `toUser(row)` to produce the JSON-safe `User` without `hashedPassword`. Dev/build/typecheck scripts rebuild shared first. See [shared contracts](../shared/README.md).

## Authentication

- `POST /api/auth/register`: `{ "username": "Gator", "email": "player@ufl.edu", "password": "password123" }`. Returns `201` with `{ "user": ... }`. Passwords are bcrypt-hashed at cost 12 and limited to 72 UTF-8 bytes.
- `POST /api/auth/login`: `{ "email": "player@ufl.edu", "password": "password123" }`. Email matching ignores case; passwords are preserved exactly. Uses the shared `loginRequestSchema` and returns `200` matching `loginResponseSchema`: `{ "user": ..., "accessToken": "...", "tokenType": "Bearer", "expiresIn": 900 }`. Incorrect credentials return the same `401` message for unknown users and incorrect passwords. Invalid input returns `400` with `message` and `fieldErrors`. Unsupported body charsets or encodings return JSON `415` errors.
- `GET /api/auth/me`: send `Authorization: Bearer <accessToken>`. Returns `{ "user": ... }`; missing, expired, invalid tokens and deleted users return `401` with a `WWW-Authenticate` header.

JWTs use HS256, a user UUID in `sub`, unique token IDs, issued-at and expiry timestamps, and fixed issuer/audience checks. Tokens contain no passwords or profile information. Authentication responses use `Cache-Control: no-store`. There are no refresh tokens or server-side logout/revocation: log in again after expiration; rotating the signing secret invalidates existing tokens.

Protect future routes by mounting `requireAuth` from `src/middleware/require-auth.ts` before their handler. Read the verified UUID from `res.locals.userId` (typed with `AuthLocals`); apply account existence and resource permissions as needed, as `/me` does.

GET and PATCH `/api/me/profile` use `createProfileRouter({ store: profileStore })`. The router runs `requireAuth` directly and the PostgreSQL store scopes both reads and updates to the verified user ID. PATCH accepts partial updates and never creates a missing profile. See [profile integration](src/routes/profile/INTEGRATION.md).

Registration allows 50 requests per IP per hour, counting successes and failures. Login allows 10 failed requests per IP/email pair per 15 minutes; email casing does not create a new quota, and successful logins do not consume the failure quota. A separate ceiling of 300 total login requests per IP per 15 minutes limits requests across different emails and includes successes. The quotas are independent, so registration traffic does not consume login allowances and one email's failures do not exhaust another email's failure quota. Limits return JSON `429` and `Retry-After`. IPv6 addresses are grouped into /56 subnets, following the library's default policy. The default rate-limit stores are in memory per server process. For multiple instances, configure shared stores; behind a reverse proxy, configure Express `trust proxy` for the actual trusted proxy topology before relying on client IP limits. Use HTTPS in deployment.

The frontend and server use **email/password**. The frontend calls the login API, validates `accessToken`, `tokenType`, and `expiresIn`, and verifies saved sessions with `/me`. See [frontend authentication](../frontend/README.md) and [deferred considerations](../shared/docs/deferred-considerations.md).

`bun run test` runs HTTP tests against the real Express app, bcrypt, and JWT implementation, with stubbed database queries and test-only configuration. It covers account/profile registration, public serialization, credential failures, validation, expired/forged tokens, mounted profile routes and ownership filters, rate limiting, and configuration. It does not require or connect to PostgreSQL. Apply the migrations before checking real persistence through the running app.
