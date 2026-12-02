# Tournament API

PBI #42 owns the Express handlers. These routes are planned.

| Method and path | Successful response |
| --- | --- |
| `GET /api/tournaments` | 200 with a `tournaments` array. An empty list returns `{"tournaments":[]}`. |
| `GET /api/tournaments/:id` | 200 with the public tournament. |
| `POST /api/tournaments` | 201 with the saved tournament and its detail path in the `Location` header. |
| `PATCH /api/tournaments/:id` | 200 with the full updated tournament. Omitted fields keep their saved values. |

Use the existing Bearer session middleware. Resolve the account and its current role on each request. On writes, enforce resource ownership in the database operation. Serialize saved records with the shared public contract.

| Error | When to return it |
| --- | --- |
| 400 | A parameter, query, or write fails validation. Include field errors when the user can correct a field. |
| 401 | The session is missing or invalid, or its account no longer exists. |
| 403 | The signed-in account's current role cannot perform the operation. |
| 404 | The tournament is missing, or the manager making the write does not own it. |
| 500 | An unexpected storage failure prevents completion. Return a generic message. |

Errors use `{ message, fieldErrors? }`. Each entry in `fieldErrors` is an array of messages keyed by input field.

The [shared tournament specification](../../shared/docs/tournaments.md#planned-http-contract) defines the write fields, list ordering, and date boundaries. Validate a one-boundary edit against the saved row in the same transaction. Use one clock instant for the list query and all its serialized rows.

For the HTTP integration suite, exercise the [publish and reschedule example](../../shared/docs/tournaments.md#worked-example) through two signed-in sessions against a migrated disposable database. Include organizer demotion, edits to historical listings, and ties in both list groups.
