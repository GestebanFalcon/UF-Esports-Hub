# Tournament pages

These pages use the [shared HTTP contract](../../shared/docs/tournaments.md#planned-http-contract). Running the full workflow requires the routes from [#42](https://github.com/GestebanFalcon/UF-Esports-Hub/issues/42).

| Page | What the user can do |
| --- | --- |
| List | Open Tournaments from navigation, see upcoming competitions and completed events, and select one for details. An empty list has its own message. |
| Detail | Open a saved listing directly or from the list. A missing tournament has its own state. A failed request offers a retry. |
| Create or edit | Enter event details in a labeled form. Open an existing listing with its saved values. After a successful save, show the saved detail. |

Wait for session restoration before fetching or showing manager controls. Use the shared paths and schemas for requests, form validation, and responses. Keep entered values after a failed save, show field errors beside their controls, and prevent repeated submissions while saving.

If a manager loses permission while editing, show the server's response and preserve the unsaved form while the session is active. After a successful edit, a player opening the detail sees the updated listing.

Convert local date/time input to UTC before submission and render saved dates in the viewer’s local time zone. Show edit controls when the signed-in manager matches the detail’s `organizerId`. The [publish and reschedule example](../../shared/docs/tournaments.md#worked-example) supplies the expected responses for the page tests.

## Frontend verification

The [page tests](../tests/tournaments/pages.test.tsx) render the application with session restoration and contract-shaped HTTP responses. They exercise publication, organizer edits, direct links, read-only access, date boundaries, validation, and save failures. The browser walkthrough against the mounted API is deferred until integration.
