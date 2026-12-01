# Tournament API

PBI #42 owns the planned Express router at `/api/tournaments`. The methods, schemas, status codes, and worked requests are in the [shared tournament specification](../../shared/docs/tournaments.md#planned-http-contract).

Mount the router behind Bearer authentication and resolve the actor's current stored role. Use the [tournaments table](../src/db/schema.ts) and the shared path, parameter, query, and write contracts. Verify the organizer when updating and validate the resulting date range against the saved row in the same transaction. Use one clock instant for the list query and all its serialized rows.

For the HTTP integration suite, exercise the [publish and reschedule example](../../shared/docs/tournaments.md#worked-example) through two signed-in sessions against a migrated disposable database. Include organizer demotion, edits to historical listings, and ties in both list groups.
