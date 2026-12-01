# Tournament listings

A tournament is a public event listing for signed-in Hub users. A manager can publish one without owning a team or scheduling a match. This specification and the shared schemas are the handoff from [#37](https://github.com/GestebanFalcon/UF-Esports-Hub/issues/37) to the [pages in #41](https://github.com/GestebanFalcon/UF-Esports-Hub/issues/41) and the [planned HTTP routes in #42](https://github.com/GestebanFalcon/UF-Esports-Hub/issues/42). Import the contracts from `@uf-esports-hub/shared`. [Tournament module](../src/tournament.ts)

## Editable fields

| JSON field | Rule |
| --- | --- |
| `name`, `game` | Both required. Trim outer whitespace and require nonblank text. Limits are 100 and 80 respectively. Repeated names are allowed, including for the same game. |
| `startsAt`, `endsAt` | Both required on create. Supply ISO UTC instants ending in `Z`, with at most millisecond precision. End must be strictly later than start. Same-day and historical listings are allowed. Date-only inputs and unknown end times are invalid. |
| `location` | Optional public text up to 200 characters, such as `Online` or a venue. |
| `description` | Optional public text up to 1000 characters. Use it for format, entry instructions, or prizes. |

Writes trim all text fields. On create, omitted optional text defaults to an empty string. On PATCH, omitted fields retain their saved values. An empty or whitespace-only string clears optional text. All fields reject `null`. A PATCH must supply at least one editable field. Both write schemas reject extra properties, including IDs, ownership, role, status, and audit timestamps. Read schemas preserve the stored text. Forms convert local date/time to UTC on submit and display saved instants in the viewer's local time zone.

## Visibility, ownership, and history

Any signed-in account can read the list and detail. On create, the server takes `organizerId` from the verified manager. Editing requires both the current stored manager role and that same organizer ID. A player or admin has read access, including after demotion from manager. The listing and organizer survive a role change. Restoring the manager role restores editing. The organizer foreign key restricts account deletion while a listing references it.

| Status | At the request's reference instant |
| --- | --- |
| `upcoming` | Before `startsAt` |
| `in_progress` | At or after `startsAt` and before `endsAt` |
| `completed` | At or after `endsAt` |

Capture one instant per response and use it for both ordering and serialization. List all events whose end is still ahead together, ordered by `startsAt ASC, id ASC`. Append completed events ordered by `endsAt DESC, id ASC`. A reschedule can move a listing between groups. The list takes an empty query, returns the entire history, and rejects unknown parameters with 400.

## Planned HTTP contract

| Method and shared path | Body and success |
| --- | --- |
| GET `tournamentPaths.list` | 200 with `{ "tournaments": [...] }`. Each summary contains exactly `id`, `name`, `game`, `startsAt`, `endsAt`, and `status`. An empty database returns `{ "tournaments": [] }`. |
| GET `tournamentPaths.detail(id)` | 200 with a bare detail object. It adds `organizerId`, `location`, and `description` to the summary. Omitted optional input appears as an empty string in detail. |
| POST `tournamentPaths.list` | Validate with `tournamentCreateSchema`. Return 201 with the saved detail and its detail path in the `Location` header. |
| PATCH `tournamentPaths.detail(id)` | Validate with `tournamentUpdateSchema`. Return 200 with the updated detail. |

Use `tournamentParamsSchema` for UUID parameters and `tournamentListQuerySchema` for the list query. Serialize records with `toTournamentSummary(row, now)` or `toTournament(row, now)`. Clients parse the corresponding `tournamentListSchema` or `tournamentResponseSchema`. Both views exclude audit timestamps and nested accounts.

On PATCH, scope the database mutation to the current organizer and role. Validate a one-boundary edit against the other saved boundary in the same atomic operation or locked transaction. Concurrent edits must still leave a valid interval. Return 400 for a resulting invalid date range with a field message. Duplicate names and edits to completed listings are valid, so the MVP defines no 409 case.

| Code | Error response |
| --- | --- |
| 400 | Invalid body, UUID, date range, or query. For example, `{"message":"Invalid tournament","fieldErrors":{"endsAt":["End must be later than start"]}}`. |
| 401 | Missing, invalid, or expired session, or deleted account. |
| 403 | A signed-in player or admin attempts a write. |
| 404 | A detail ID is missing, or a manager attempts to edit a missing or another organizer's listing. Both write cases return the same response. |
| 500 | Unexpected failure. Return a generic message. |

All errors use `tournamentErrorSchema` with a required `message` and optional `fieldErrors` mapping input names to arrays of messages.

## Worked example

On January 9 the organizing manager sends this body to `POST /api/tournaments` for a competition on January 10.

```json
{
  "name": "Gator Open",
  "game": "Valorant",
  "location": "Online",
  "startsAt": "2027-01-10T16:00:00Z",
  "endsAt": "2027-01-10T18:00:00Z"
}
```

The response is 201 with `Location: /api/tournaments/75000000-0000-4000-8000-000000000001` and this body.

```json
{
  "id": "75000000-0000-4000-8000-000000000001",
  "organizerId": "70000000-0000-4000-8000-000000000001",
  "name": "Gator Open",
  "game": "Valorant",
  "startsAt": "2027-01-10T16:00:00.000Z",
  "endsAt": "2027-01-10T18:00:00.000Z",
  "status": "upcoming",
  "location": "Online",
  "description": ""
}
```

The organizer PATCHes that detail path with `{"endsAt":"2027-01-10T19:00:00Z"}`. The 200 detail now contains `"endsAt":"2027-01-10T19:00:00.000Z"`. A player opening the same URL from a separate session sees the saved end time, displayed as 2 p.m. in Gainesville. At exactly 16:00 UTC the player's list request returns 200 with this body.

```json
{
  "tournaments": [{
    "id": "75000000-0000-4000-8000-000000000001",
    "name": "Gator Open",
    "game": "Valorant",
    "startsAt": "2027-01-10T16:00:00.000Z",
    "endsAt": "2027-01-10T19:00:00.000Z",
    "status": "in_progress"
  }]
}
```

Another manager can open the detail. Their PATCH to change the location returns 404 with `{"message":"Tournament not found"}`. The next detail read still shows `Online`. At exactly 19:00 UTC, a fresh list shows `completed` and places the event in completed history without any write.

## Persistence and deferred work

Migration 0006 creates an empty table with a generated UUID, organizer FK, required text and timestamp columns, length and range constraints, and indexes for both listing orders and organizer lookups. Status is derived on read. Duplicate names permit recurring competitions. Organizers correct mistaken listings through PATCH, including past dates. Cancellation, public removal, ownership transfer, pagination, and game/status filters are deferred. [Migration](../../backend/drizzle/0006_tournament_schemas.sql)

The listing has no team or fixture relationship. Team registration, linked fixtures, brackets, standings, and advancement are follow-ups. Existing fixtures continue to pair one managed team with a named opponent, and match records remain the source of scores. The upgrade test seeds schedules and a completed result before applying 0006 and compares the saved records afterward. [Migration test](../../backend/tests/tournament-migration.test.ts) · [Contract tests](../tests/tournament.test.ts)
