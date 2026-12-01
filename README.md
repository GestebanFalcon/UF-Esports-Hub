# UF Esports Hub

UF Esports Hub helps campus esports players find teams and follow matches. It was built for UF Gator Esports as a CEN3031 project in Fall 2026.

Signed-in users can edit their own player profile, browse teams, and view the match calendar and scores. Managers can also create teams, schedule matches for teams they own, and record or correct results. A match pairs one Hub team with a named opponent.

## How the app fits together

| Layer | Responsibility | Start here |
| --- | --- | --- |
| Frontend | React pages, forms, and tab-scoped sessions. Bun serves and bundles the app. | [Pages, API configuration, and UI structure](frontend/README.md) |
| Backend | Express verifies the caller, enforces ownership and match rules, and persists data in PostgreSQL through Drizzle. | [Setup, mounted routes, and migrations](backend/README.md) |
| Shared | A local TypeScript package defines the JSON that crosses the API boundary. Both apps use the same Zod schemas. | [Contract map and build instructions](shared/README.md) |

For example, when a manager schedules a match, the form converts local time to UTC. The match API client validates the payload, the backend checks the manager owns the selected team, and the store saves the fixture. The client validates the returned match before reporting success.

## Run locally

Use Bun, Node.js 22+, and a PostgreSQL database. Each package has its own dependencies and lockfile. The setup commands below assume you start at the repository root.

1. [Build the shared package](shared/README.md#setup) before installing either app.
2. [Configure and start the API](backend/README.md#setup). Apply migrations before serving requests. The default API address is `http://localhost:3001`.
3. In a second terminal, [start the frontend](frontend/README.md#setup) and open `http://localhost:5173`.
4. Register and sign in. New accounts have the player role. To try the manager workflow, [grant your development account manager access](shared/docs/roles.md#development-fixtures), reload the page, and create a team.

## Contributing

Read the [repository conventions](CONTRIBUTING.md) for code style, contract changes, migrations, and the checks to run. The package guides link to feature rules and integration details.
