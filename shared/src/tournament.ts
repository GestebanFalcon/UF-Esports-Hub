import { z } from "zod";

export const tournamentPaths = {
  list: "/api/tournaments",
  detail: (id: string) => `/api/tournaments/${encodeURIComponent(id)}`,
} as const;

export const tournamentParamsSchema = z.object({ id: z.uuid() }).strict();
export type TournamentParams = z.infer<typeof tournamentParamsSchema>;

export const tournamentErrorSchema = z.object({
  message: z.string().min(1),
  fieldErrors: z.record(z.string(), z.array(z.string())).optional(),
});
export type TournamentError = z.infer<typeof tournamentErrorSchema>;

export const tournamentFieldLimits = {
  name: 100,
  game: 80,
  location: 200,
  description: 1000,
} as const;

export const tournamentStatusSchema = z.enum(["upcoming", "in_progress", "completed"]);
export type TournamentStatus = z.infer<typeof tournamentStatusSchema>;

const name = z.string().max(tournamentFieldLimits.name)
  .refine((value) => value.trim().length > 0, "Tournament name is required");
const game = z.string().max(tournamentFieldLimits.game)
  .refine((value) => value.trim().length > 0, "Game is required");
const location = z.string().max(tournamentFieldLimits.location);
const description = z.string().max(tournamentFieldLimits.description);
// Date and the database columns both preserve milliseconds.
const instant = z.iso.datetime().refine((value) => !/\.\d{4}/.test(value), "Use at most three fractional digits");
const rangeError = { path: ["endsAt"], message: "End must be later than start" };

function validRange(input: { startsAt?: string; endsAt?: string }) {
  return input.startsAt === undefined || input.endsAt === undefined
    || Date.parse(input.startsAt) < Date.parse(input.endsAt);
}

const writeFields = z.object({
  name: z.string().trim().pipe(name),
  game: z.string().trim().pipe(game),
  startsAt: instant,
  endsAt: instant,
  location: z.string().trim().pipe(location),
  description: z.string().trim().pipe(description),
}).strict();

export const tournamentCreateSchema = writeFields.extend({
  location: writeFields.shape.location.default(""),
  description: writeFields.shape.description.default(""),
}).refine(validRange, rangeError);
export type TournamentCreate = z.infer<typeof tournamentCreateSchema>;

export const tournamentUpdateSchema = writeFields.partial().refine(
  (input) => Object.values(input).some((value) => value !== undefined),
  "Provide at least one tournament field",
).refine(validRange, rangeError);
export type TournamentUpdate = z.infer<typeof tournamentUpdateSchema>;

export const tournamentListQuerySchema = z.object({}).strict();
export type TournamentListQuery = z.infer<typeof tournamentListQuerySchema>;

const summaryFields = {
  id: z.uuid(),
  name,
  game,
  startsAt: instant,
  endsAt: instant,
  status: tournamentStatusSchema,
};
const detailFields = { organizerId: z.uuid(), location, description };

export const tournamentSummarySchema = z.object(summaryFields).refine(validRange, rangeError);
export type TournamentSummary = z.infer<typeof tournamentSummarySchema>;

export const tournamentSchema = z.object({ ...summaryFields, ...detailFields }).refine(validRange, rangeError);
export type Tournament = z.infer<typeof tournamentSchema>;

export const tournamentResponseSchema = tournamentSchema;
export type TournamentResponse = z.infer<typeof tournamentResponseSchema>;

export const tournamentListSchema = z.object({ tournaments: z.array(tournamentSummarySchema) });
export type TournamentList = z.infer<typeof tournamentListSchema>;

export const tournamentRecordSchema = z.object({
  id: z.uuid(),
  name,
  game,
  ...detailFields,
  startsAt: z.date(),
  endsAt: z.date(),
  createdAt: z.date(),
  updatedAt: z.date(),
}).refine((row) => row.startsAt < row.endsAt, rangeError);
export type TournamentRecord = z.infer<typeof tournamentRecordSchema>;

export function tournamentStatusAt(startsAt: Date, endsAt: Date, now: Date): TournamentStatus {
  if (now < startsAt) return "upcoming";
  if (now < endsAt) return "in_progress";
  return "completed";
}

// Pass the same clock instant to every serializer in a list response.
export function toTournamentSummary(record: TournamentRecord, now: Date): TournamentSummary {
  return tournamentSummarySchema.parse({
    id: record.id,
    name: record.name,
    game: record.game,
    startsAt: record.startsAt.toISOString(),
    endsAt: record.endsAt.toISOString(),
    status: tournamentStatusAt(record.startsAt, record.endsAt, now),
  });
}

export function toTournament(record: TournamentRecord, now: Date): Tournament {
  return tournamentSchema.parse({
    ...toTournamentSummary(record, now),
    organizerId: record.organizerId,
    location: record.location,
    description: record.description,
  });
}
