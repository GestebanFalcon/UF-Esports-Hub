# User roles and development data

Accounts have one global role stored in `users.role`: `player`, `manager`, or `admin`. The PostgreSQL enum and shared `userRoleSchema` use the same values. Public authenticated user responses include the role; profiles, team responses, and rosters do not include account roles.

## Access and ownership

| Role | Read teams | Create teams | Update teams |
| --- | --- | --- | --- |
| player | Yes | No | No |
| manager | Yes | Yes | Own teams only |
| admin | Yes | No | No |

Team ownership and roster membership remain separate database relationships. Owning a team does not grant manager access. The admin role has no team-write override in the current policy. Other administrative operations require their own endpoints and authorization rules.

Registration always creates a player account. Client-supplied roles are stripped from registration requests and rejected by profile and team write schemas. There is no public role-change endpoint. The team API verifies the JWT subject and reads the account's current role from the database on every request; JWTs do not contain roles. Demotion therefore takes effect without waiting for a token to expire.

## Existing databases

Migration `0004_user_roles` adds the enum and the non-null role column with a player default. For a database matching the existing migration history, all saved accounts become players while IDs, password hashes, profile values, teams, and memberships are preserved. Future registrations also default to player. No accounts are automatically promoted based on team ownership.

Apply pending migrations before starting the updated application:

```sh
cd backend
bun run db:migrate
```

If a database previously received migrations from the older role branch, inspect its actual schema and migration journal before applying this migration. Reconcile that history while preserving existing role values; do not reset the database or rewrite migrations already applied to other databases.

## Development fixtures

Run the ordinary team seed only when sample data is wanted:

```sh
cd backend
bun run db:seed
```

The seed keeps its fixed account and team IDs and disabled password hashes. Newly inserted fixture accounts default to player, with no elevated grants. Re-running it preserves saved edits, passwords, and explicitly assigned roles. The command is disabled when `NODE_ENV=production`; it never runs automatically during startup or migration.

For login-based testing, register actual development accounts and assign a role explicitly by user UUID:

```sh
cd backend
bun run users:set-role --user-id <registered-user-uuid> --role manager
```

The command accepts player, manager, or admin, updates only the selected account's role and update timestamp, and is a no-op when that role is already assigned. It does not create accounts, change passwords, alter profiles, or assign ownership. The UUID is available in registration/login responses and `/api/auth/me`. This development-only command is disabled when `NODE_ENV=production`; production grants need a controlled operator workflow. There is no seeded default administrator.

After an external role change, reload the frontend or log in again so `/api/auth/me` or login refreshes the displayed user role. Server authorization already uses the current database value.

## Verification

Backend tests migrate a populated disposable PostgreSQL database from `0003` to `0004`, compare existing records, check default roles and constraints, and repeat migration and seed operations after explicit grants and demotions. API tests use stored roles and verify that the same JWT loses write access immediately after a database role change.
