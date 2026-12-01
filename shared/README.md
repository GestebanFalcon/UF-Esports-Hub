# Shared API contracts

`@uf-esports-hub/shared` defines the data that the frontend sends and the backend returns. Its Zod schemas validate values at runtime and supply the TypeScript types used by both apps. PostgreSQL tables and migrations live in the backend.

## Setup

From the repository root, build the package before installing dependencies in either app.

```sh
cd shared
bun install
bun run build
```

Both apps depend on `file:../shared` and import from `@uf-esports-hub/shared`. The package exposes compiled JavaScript and type declarations from `dist/` through [src/index.ts](src/index.ts), its source entry point. The apps rebuild shared before development, tests, typechecks, and builds. During an active development session, `bun run dev` in this package watches for changes. After adding or renaming files or exports, rebuild shared and rerun `bun install` in both apps to refresh their local copies.

## Contract map

| Module | What it defines |
| --- | --- |
| [user.ts](src/user.ts) | Account identity and roles. `toUser` selects account fields and converts database timestamps to ISO UTC strings. Password hashes stay in the record. [Roles and grants](docs/roles.md) |
| [auth.ts](src/auth.ts) | Registration and login forms, request bodies, success envelopes, and field errors. Registration checks password confirmation in the form and strips it from the API body. |
| [profile.ts](src/profile.ts) | The signed-in player's profile and editable fields. The response contains display name, favorite game, and bio. On PATCH, omission preserves a value and `null` clears either optional field. [Profile API](../backend/src/routes/profile/INTEGRATION.md) |
| [team.ts](src/team.ts) | Team details, list and write shapes, paths, and roster member identity. Ownership and roster membership are independent. The roster contract anticipates a future endpoint. [Teams](docs/teams.md) |
| [match.ts](src/match.ts) | Fixtures, bounded calendar queries, scheduling edits, and score pairs. `toMatch` converts the stored date to UTC text and groups the two score columns into a nullable result. [Match lifecycle](docs/matches.md#lifecycle-and-concurrency) |
| [tournament.ts](src/tournament.ts) | Event listings, organizer edits, UTC dates, derived status, and summary/detail serializers. [Tournament specification](docs/tournaments.md) |

## Following a contract through the app

For a team creation request, both the [frontend client](../frontend/src/features/teams/api.ts) and the [backend router](../backend/src/routes/teams/index.ts) validate the body with `teamCreateSchema`. It trims name, game, and description and rejects extra fields. The server supplies the owner's ID from the verified session. The [team store](../backend/src/routes/teams/store.ts) calls `toTeam` to select the public fields. The client parses that JSON with `teamResponseSchema`, which preserves saved text.

Use the schema for the endpoint's actual response. A team detail is a bare `Team`, a list is `{ teams }`, and an account lookup is `{ user }`. `User` contains authenticated account data, including email. Profile and roster serializers each expose a narrower set of fields.

## Changing a contract

1. Edit the domain module and its inferred types. Export new public symbols through [src/index.ts](src/index.ts). The [shared conventions](../CONTRIBUTING.md#shared-contracts) cover naming, strict resource writes, public serialization, and NodeNext imports.
2. Check the backend and frontend call sites. A schema can validate a score pair, but the backend must check stored match status and current ownership. The server also enforces bcrypt's [72-byte password limit](docs/deferred-considerations.md#align-password-validation).
3. Run `bun run test`, `bun run typecheck`, and `bun run build` here and in both consumers. [Shared tests](tests) cover write boundaries, read-value preservation, and the exact public fields.
