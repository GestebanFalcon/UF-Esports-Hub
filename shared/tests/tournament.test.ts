import { expect, test } from "bun:test";
import {
  toTournament,
  toTournamentSummary,
  tournamentCreateSchema,
  tournamentErrorSchema,
  tournamentFieldLimits,
  tournamentListQuerySchema,
  tournamentListSchema,
  tournamentParamsSchema,
  tournamentPaths,
  tournamentRecordSchema,
  tournamentResponseSchema,
  tournamentUpdateSchema,
} from "../src/index";

const create = {
  name: "Gator Open",
  game: "Valorant",
  startsAt: "2027-01-10T16:00:00.000Z",
  endsAt: "2027-01-10T18:00:00.000Z",
};

const record = {
  ...create,
  id: "75000000-0000-4000-8000-000000000001",
  organizerId: "70000000-0000-4000-8000-000000000001",
  startsAt: new Date(create.startsAt),
  endsAt: new Date(create.endsAt),
  location: " Online ",
  description: " Single elimination ",
  createdAt: new Date("2027-01-01T00:00:00Z"),
  updatedAt: new Date("2027-01-01T00:00:00Z"),
};

test("tournament routes escape IDs and validate UUID parameters", () => {
  const id = "75000000-0000-4000-8000-000000000001";
  expect(tournamentPaths.list).toBe("/api/tournaments");
  expect(tournamentPaths.detail(id)).toBe(`/api/tournaments/${id}`);
  expect(tournamentPaths.detail("a/b")).toBe("/api/tournaments/a%2Fb");
  expect(tournamentParamsSchema.parse({ id })).toEqual({ id });
  expect(tournamentParamsSchema.safeParse({ id: "invalid" }).success).toBe(false);
  expect(tournamentParamsSchema.safeParse({ id, role: "manager" }).success).toBe(false);
});

test("validation errors can identify the fields a user needs to correct", () => {
  const error = { message: "Invalid tournament", fieldErrors: { name: ["Required"] } };
  expect(tournamentErrorSchema.parse(error)).toEqual(error);
  expect(tournamentErrorSchema.parse({ message: "Tournament not found" }))
    .toEqual({ message: "Tournament not found" });
});

test("creation trims text, requires the event and dates, and supplies empty optional details", () => {
  expect(tournamentCreateSchema.parse({ ...create, name: " Gator Open ", game: " Valorant " }))
    .toEqual({ ...create, location: "", description: "" });
  for (const field of ["name", "game", "startsAt", "endsAt"]) {
    expect(tournamentCreateSchema.safeParse({ ...create, [field]: undefined }).success).toBe(false);
  }
  for (const field of ["name", "game"]) {
    expect(tournamentCreateSchema.safeParse({ ...create, [field]: " \t " }).success).toBe(false);
  }
});

test("text fields accept their limit and reject an extra character on both writes", () => {
  for (const [field, limit] of Object.entries(tournamentFieldLimits)) {
    const atLimit = { [field]: "x".repeat(limit) };
    const tooLong = { [field]: "x".repeat(limit + 1) };
    expect(tournamentCreateSchema.safeParse({ ...create, ...atLimit }).success).toBe(true);
    expect(tournamentUpdateSchema.safeParse(atLimit).success).toBe(true);
    expect(tournamentCreateSchema.safeParse({ ...create, ...tooLong }).success).toBe(false);
    expect(tournamentUpdateSchema.safeParse(tooLong).success).toBe(false);
  }
});

test("PATCH preserves omitted values and clears optional details using empty or blank text", () => {
  expect(tournamentUpdateSchema.parse({ game: "  Go  " })).toEqual({ game: "Go" });
  expect(tournamentUpdateSchema.parse({ location: " ", description: "" })).toEqual({ location: "", description: "" });
  for (const input of [{}, { location: undefined }, { location: null }, { description: null }]) {
    expect(tournamentUpdateSchema.safeParse(input).success).toBe(false);
  }
});

test("writes reject server-owned and unknown fields even alongside a valid edit", () => {
  for (const field of ["id", "organizerId", "status", "createdAt", "updatedAt", "role", "teamId", "unknown"]) {
    expect(tournamentCreateSchema.safeParse({ ...create, [field]: "extra" }).success).toBe(false);
    expect(tournamentUpdateSchema.safeParse({ name: "Winter Open", [field]: "extra" }).success).toBe(false);
  }
});

test("dates require UTC instants at millisecond precision and a strictly positive duration", () => {
  for (const value of ["2027-01-10", "2027-01-10T16:00", "2027-01-10T11:00:00-05:00",
    "2027-01-10T16:00:00.0001Z", "2027-02-30T12:00:00Z"]) {
    expect(tournamentUpdateSchema.safeParse({ startsAt: value }).success).toBe(false);
  }
  for (const endsAt of [create.startsAt, "2027-01-10T15:59:59.999Z"]) {
    expect(tournamentCreateSchema.safeParse({ ...create, endsAt }).success).toBe(false);
    expect(tournamentUpdateSchema.safeParse({ startsAt: create.startsAt, endsAt }).success).toBe(false);
  }
  expect(tournamentCreateSchema.safeParse({ ...create, endsAt: "2027-01-10T16:00:00.001Z" }).success).toBe(true);
  expect(tournamentUpdateSchema.parse({ endsAt: create.endsAt })).toEqual({ endsAt: create.endsAt });
  expect(tournamentRecordSchema.safeParse({ ...record, endsAt: record.startsAt }).success).toBe(false);
});

test("status changes at the inclusive start and exclusive end on the next read", () => {
  for (const [now, status] of [
    ["2027-01-10T15:59:59.999Z", "upcoming"],
    [create.startsAt, "in_progress"],
    ["2027-01-10T17:59:59.999Z", "in_progress"],
    [create.endsAt, "completed"],
  ]) {
    expect(toTournament(record, new Date(now)).status).toBe(status);
    expect(toTournamentSummary(record, new Date(now)).status).toBe(status);
  }
});

test("serializers and public schemas preserve saved text and expose the exact fields for each view", () => {
  const row = { ...record, name: "  Gator Open  ", email: "private@example.test", organizer: { role: "manager" } };
  const summary = { ...create, id: row.id, name: row.name, status: "upcoming" };
  const detail = { ...summary, organizerId: row.organizerId, location: row.location, description: row.description };
  expect(tournamentRecordSchema.parse(row)).toEqual({ ...record, name: row.name });
  expect(toTournamentSummary(row, row.createdAt)).toEqual(summary);
  expect(toTournament(row, row.createdAt)).toEqual(detail);
  expect(tournamentResponseSchema.parse({ ...row, ...detail })).toEqual(detail);
  expect(tournamentListSchema.parse({ tournaments: [{ ...row, ...detail }] })).toEqual({ tournaments: [summary] });
});

test("the list accepts an empty query and result and rejects unsupported filters", () => {
  expect(tournamentListQuerySchema.parse({})).toEqual({});
  expect(tournamentListSchema.parse({ tournaments: [] })).toEqual({ tournaments: [] });
  for (const key of ["status", "game", "page", "limit"]) {
    expect(tournamentListQuerySchema.safeParse({ [key]: "1" }).success).toBe(false);
  }
});
