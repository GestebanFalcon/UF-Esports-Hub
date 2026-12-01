# Tournament pages

PBI #41 owns the signed-in browsing and management pages. Use the [shared tournament specification](../../shared/docs/tournaments.md) for editable fields, status, list ordering, and permissions.

| Page | What the user can do |
| --- | --- |
| List | Open Tournaments from navigation, see upcoming competitions and completed events, and select one for details. An empty list has its own message. |
| Detail | Open a saved listing directly or from the list. A missing tournament has its own state. A failed request offers a retry. |
| Create or edit | Enter event details in a labeled form. Open an existing listing with its saved values. After a successful save, show the saved detail. |

Wait for session restoration before fetching or showing manager controls. Use the shared paths and schemas for requests, form validation, and responses. Keep entered values after a failed save, show field errors beside their controls, and prevent repeated submissions while saving.

If a manager loses permission while editing, show the server's response and preserve the unsaved form while the session is active. After a successful edit, a player opening the detail sees the updated listing.

Convert local date/time input to UTC before submission and render saved dates in the viewer’s local time zone. Show edit controls when the signed-in manager matches the detail’s `organizerId`. The [publish and reschedule example](../../shared/docs/tournaments.md#worked-example) supplies the expected responses for the page tests.
