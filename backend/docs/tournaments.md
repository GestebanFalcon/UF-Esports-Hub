# Tournament API

Send `Authorization: Bearer <accessToken>` on every request. Signed-in accounts can browse. Managers can publish events and edit their own listings, including completed ones. The server derives the organizer from the verified session and checks the current account role on each request.

| Method and path | Successful response |
| --- | --- |
| `GET /api/tournaments` | 200 with a `tournaments` array of summaries. An empty list returns `{"tournaments":[]}`. Send no query parameters. |
| `GET /api/tournaments/:id` | 200 with the public detail, including `organizerId`, `location`, and `description`. |
| `POST /api/tournaments` | 201 with the saved detail and its path in the `Location` header. |
| `PATCH /api/tournaments/:id` | 200 with the full updated detail. Omitted fields retain their values. Send an empty string to clear location or description. |

Each list response uses one instant for both ordering and status. Active and upcoming entries sort by start time ascending, followed by completed entries by end time descending. Ties in each group sort by ID ascending. Status changes at the saved start and end instants.

## Publish, reschedule, and read from a second session

In the example below, `API` is the backend origin. `MANAGER_TOKEN` and `PLAYER_TOKEN` come from logging in to two separate accounts.

```sh
curl -i -X POST "$API/api/tournaments" \
  -H "Authorization: Bearer $MANAGER_TOKEN" -H 'Content-Type: application/json' \
  -d '{"name":"Gator Open","game":"Valorant","location":"Online","startsAt":"2027-01-10T16:00:00Z","endsAt":"2027-01-10T18:00:00Z"}'
```

Set `DETAIL_PATH` to the relative path returned in the 201 response's `Location` header. The manager can extend the event with a single-field PATCH. The player's next GET returns that saved end time as `2027-01-10T19:00:00.000Z`.

```sh
curl -i -X PATCH "$API$DETAIL_PATH" \
  -H "Authorization: Bearer $MANAGER_TOKEN" -H 'Content-Type: application/json' \
  -d '{"endsAt":"2027-01-10T19:00:00Z"}'

curl "$API$DETAIL_PATH" -H "Authorization: Bearer $PLAYER_TOKEN"
curl "$API/api/tournaments" -H "Authorization: Bearer $PLAYER_TOKEN"
```

For the tournament pages, use `tournamentPaths.list` and `tournamentPaths.detail(id)` from `@uf-esports-hub/shared`. Parse the list envelope with `tournamentListSchema` and the detail, create, and update responses with `tournamentResponseSchema`. The shared specification includes the exact JSON for this example. [Worked responses](../../shared/docs/tournaments.md#worked-example)

## Errors

Errors contain a `message` and optional `fieldErrors` mapping input names to arrays of messages.

| Status | Meaning |
| --- | --- |
| 400 | Invalid ID, list query, or write. Changing one date boundary checks the resulting interval against the saved row. An invalid interval returns `{"message":"Invalid tournament","fieldErrors":{"endsAt":["End must be later than start"]}}`. |
| 401 | Missing, invalid, or expired token, or a deleted account. |
| 403 | A player or admin attempted a write. An organizer demoted to player receives this response with their existing token. |
| 404 | A detail is missing, or the manager attempted to edit another organizer's listing. Both missing and unowned write targets return `{"message":"Tournament not found"}`. |
| 500 | An unexpected storage failure prevented completion. The response contains a generic message. |

Repeated names and historical edits are valid. The complete list of editable fields and limits lives in the [shared tournament contract](../../shared/docs/tournaments.md#editable-fields). The [mounted route tests](../tests/tournament-api.test.ts) exercise the signed-session workflow against a migrated disposable database.
