# UF Esports Hub frontend

The React app lets players manage their profiles and follow teams and matches. Managers use the same app to create teams, schedule fixtures, and post results.

## Setup

Build the [shared package](../shared/README.md#setup) and start the [backend](../backend/README.md#setup). Start in the repository root.

```sh
cd frontend
bun install
bun run dev
```

Open `http://localhost:5173`. The Bun server serves the app HTML for every path, so links such as `/matches/create` work on refresh. `PORT` changes the frontend port. The backend's development CORS setting expects port 5173 on localhost.

## Pages

| Path | What the user can do |
| --- | --- |
| `/`, `/register`, `/login` | Visit the landing page, create an account, or sign in with email and password. Registration prompts the user to log in. |
| `/profile`, `/profile/edit` | View and edit the signed-in player's display name, favorite game, and bio. Cancel restores the last saved profile. [Profile integration](PROFILE_INTEGRATION.md) |
| `/teams`, `/teams/:id` | Browse teams and read team details after sign-in. |
| `/teams/create` | Create a team as a manager. Success opens the new team's detail page. |
| `/matches` | View the past and next 93 days. Managers can edit their teams' fixtures and enter, correct, or clear results. |
| `/matches/create` | Schedule a match for a team the manager owns. Enter an opponent name and a local date and time. |
| `/tournaments`, `/tournaments/:id` | Browse current competitions and completed history, then open a listing for dates and venue details. |
| `/tournaments/create`, `/tournaments/:id/edit` | Publish as a manager or edit a listing as its organizing manager. |

The [tournament page guide](docs/tournaments.md) covers viewing and editing listings and the API dependency for these pages.

Team editing, match cancellation/reactivation, and match deletion are available through the API only. Roster management has no mounted endpoint. Manager controls use the role from the last login or session restore. Reload after a role change to refresh the controls. The server checks current permissions on every write. [Team API](../backend/src/routes/teams/INTEGRATION.md) · [Match API](../backend/src/routes/matches/README.md)

## Project structure

| Location | Responsibility |
| --- | --- |
| [main.tsx](src/main.tsx) and [app/App.tsx](src/app/App.tsx) | Mount React, select the page by pathname, handle trailing slashes and browser history, and pass session state to pages. Unmatched paths render the not-found page. |
| [pages/](src/pages) | Compose the screen from feature components. Signed-in pages wait for session restoration before loading data. |
| [features/](src/features) | Each feature owns its API client and UI. Team and match query hooks manage loading, retry, and request cancellation. Form components and hooks handle drafts and validation. |
| [components/](src/components) and [styles/](src/styles) | Shared layout and UI controls, plus base and page styles. Profile styles live with the profile feature. |

Use PascalCase for component filenames and kebab-case for hook modules. Keep request handling in the feature that owns the endpoint. For example, [the match query hook](src/features/matches/use-matches-query.ts) issues two adjacent requests to fit the API's 93-day window limit. The list displays the returned UTC instants in the viewer's time zone.

## Sessions and API requests

The [auth client](src/features/auth/client.ts) keeps the current user in memory. It saves only Bearer credentials and expiry in `sessionStorage`. On reload, it calls `GET /api/auth/me` to restore the account. A temporary verification failure preserves credentials for retry. If storage is unavailable, the session lasts for the current page.

Feature clients attach the token and parse server JSON with shared schemas. A 401 for the active session signs the user out. A late 401 from an older request leaves a newer login intact. Expiry requires a fresh login. [Session limitations](../shared/docs/deferred-considerations.md#authentication-follow-ups)

## API configuration

[config/api.ts](src/config/api.ts) builds API URLs. `BUN_PUBLIC_API_ORIGIN` defaults to `http://localhost:3001`. To change it, copy `.env.example` to `.env` in this package and set the backend origin, for example `https://api.example.com`. Feature clients append the `/api/...` path.

The [Bun plugin](scripts/api-origin-plugin.ts) embeds this public value when bundling. Restart the Bun server or rebuild static assets after changing it. A different browser origin also needs a matching CORS change in the API.

## Build and verification

- `bun run start` serves the app with Bun in production mode.
- `bun run build` writes a static bundle to `dist/`. For static hosting, route page requests to `index.html`. The build script clears its output directory, including a custom directory passed with `--outdir`.
- `bun run typecheck` checks app code, tooling, and tests. `bun run test` runs the [frontend suite](tests) with Happy DOM and React Testing Library for interaction tests.
