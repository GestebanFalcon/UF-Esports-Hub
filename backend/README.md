# UF Esports Hub backend

The Express API handles authentication, player profiles, teams, matches, and tournaments. Bun manages packages and scripts. Node.js runs the compiled server. Drizzle maps TypeScript records to PostgreSQL.

## Setup

Build the [shared package](../shared/README.md#setup) first. From the repository root, install the API and copy the environment template.

```sh
cd backend
bun install
cp .env.example .env
```

Create a PostgreSQL database, then set these values in `.env`.

| Variable | Value |
| --- | --- |
| `DATABASE_URL` | Connection string for the database you created |
| `JWT_SECRET` | At least 32 bytes of random secret material. Generate a value with `openssl rand -hex 32`. |
| `JWT_EXPIRES_IN_SECONDS` | Optional integer from 1 to 86400. Defaults to 900 (15 minutes). |
| `PORT` | Defaults to 3001. Browser CORS allows `http://localhost:5173`. |

```sh
bun run db:migrate
bun run dev
```

`GET /health` returns `{"status":"ok"}` while the process is serving requests. Use a database-backed route to verify persistence. For a production build, run `bun run build` followed by `bun run start` (Node.js 22+).

## Request flow

[app.ts](src/app.ts) sets CORS, caps JSON bodies at 10 KB, mounts the feature routers, and installs the error handler. [index.ts](src/index.ts) starts the listener. Tests can import the app separately.

| Location | Responsibility |
| --- | --- |
| [auth/](src/auth) and [middleware/](src/middleware) | Sign and verify tokens, check the manager role, limit auth requests, and translate parser errors into JSON. |
| [routes/auth/](src/routes/auth) | Account handlers query Drizzle directly. Registration creates the user and initial profile in one transaction. |
| [routes/profile/](src/routes/profile), [routes/teams/](src/routes/teams), [routes/matches/](src/routes/matches), [routes/tournaments/](src/routes/tournaments) | Router factories accept a store. Routers validate HTTP input and map outcomes to status codes. Stores scope queries to the actor and serialize records for the response. |
| [db/schema.ts](src/db/schema.ts) and [drizzle/](drizzle) | Table definitions and versioned SQL migrations. [db/index.ts](src/db/index.ts) creates the connection pool. |

Protected routes take the verified user ID from `res.locals.userId`. Team, match, and tournament routes look up the current account role on each request. Managers can edit tournaments they organize and teams or matches for teams they own. Demoting a manager takes effect on the next request, even with the same token.

## Mounted routes

| Path | Operations | Details |
| --- | --- | --- |
| `/api/auth` | Register, log in, read the signed-in account | [Authentication](#authentication) |
| `/api/me/profile` | GET or PATCH the caller's profile. A missing profile returns 404. | [Profile fields and responses](src/routes/profile/INTEGRATION.md) |
| `/api/teams` | List, read by ID, create, and update. The roster path is reserved for future use. | [Team endpoints and ownership](src/routes/teams/INTEGRATION.md) |
| `/api/matches` | List by date range, read by ID, create, edit, delete, replace or clear results. | [Match endpoints, status conflicts, and locking](src/routes/matches/README.md) |
| `/api/tournaments` | List all events, read by ID, publish, and edit as the organizer. | [Tournament API and integration examples](docs/tournaments.md) |

## Authentication

| Request | Success |
| --- | --- |
| `POST /api/auth/register` with username, email, and password | 201 with `{ user }`. The new player gets a profile initialized from the username. |
| `POST /api/auth/login` with email and password | 200 with `{ user, accessToken, tokenType, expiresIn }`. Email matching ignores case. |
| `GET /api/auth/me` with `Authorization: Bearer <accessToken>` | 200 with `{ user }`. A missing, expired, or invalid token or a deleted account returns 401. |

Passwords are preserved exactly. The server limits them to 72 UTF-8 bytes and uses bcrypt at cost 12. Login returns the same 401 for an unknown email or incorrect password. Invalid inputs return 400 with field errors. Auth responses set `Cache-Control: no-store`.

HS256 tokens identify the user by UUID in `sub` and have a unique ID, issuer, audience, issue time, and expiry. Expiry requires another login. Logout clears the browser session. An issued token stays usable until expiry or signing-secret rotation.

[Rate limits](src/middleware/auth-rate-limit.ts) allow 50 registrations per IP per hour. Login allows 10 failures per IP/email pair and 300 total attempts per IP per 15 minutes. A 429 includes `Retry-After`. Counters are per process. A multi-instance deployment needs a shared store for consistent limits. Configure trusted proxies for the deployment topology and serve the API over HTTPS.

## Migrations and development data

After editing the schema, run `bun run db:generate`, review the SQL and metadata, then apply it with `bun run db:migrate`. The migration chain initializes profiles for older accounts and assigns existing users the player role. See the [database conventions](../CONTRIBUTING.md#backend-and-database).

For sample teams, run `bun run db:seed`. Fixture accounts have disabled logins. To test writes, register a development user and run `bun run users:set-role --user-id <UUID> --role manager`. Both commands are disabled in production. [Role and fixture details](../shared/docs/roles.md)

## Verification

Run `bun run test`, `bun run typecheck`, and `bun run build` from this package. HTTP tests use Node's test runner and signed test tokens. Store stubs cover HTTP behavior. Disposable PGlite databases exercise migrations, constraints, and team, match, and tournament persistence. PGlite serializes transactions, so cross-connection lock behavior requires PostgreSQL.
