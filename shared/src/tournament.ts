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
