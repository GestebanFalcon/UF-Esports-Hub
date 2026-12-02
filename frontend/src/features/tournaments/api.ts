import {
  tournamentCreateSchema,
  tournamentErrorSchema,
  tournamentListSchema,
  tournamentParamsSchema,
  tournamentPaths,
  tournamentResponseSchema,
  tournamentUpdateSchema,
  type TournamentCreate,
  type TournamentUpdate,
} from "@uf-esports-hub/shared";
import { API_ORIGIN } from "../../config/api";
import { authClient } from "../auth/client";

export class TournamentApiError extends Error {
  constructor(public status: number, message: string, public fieldErrors: Record<string, string[]> = {}) {
    super(message);
  }
}

async function request<T>(
  path: string,
  schema: { parse(value: unknown): T },
  init: RequestInit = {},
): Promise<T> {
  const session = authClient.getSnapshot();
  if (!session || session.expiresAt <= Date.now()) {
    authClient.logout();
    throw new TournamentApiError(401, "Sign in to view tournaments.");
  }
  let response: Response;
  try {
    response = await fetch(API_ORIGIN + path, {
      ...init,
      headers: {
        Accept: "application/json",
        Authorization: `${session.tokenType} ${session.accessToken}`,
        ...(init.body && { "Content-Type": "application/json" }),
      },
    });
  } catch (error) {
    if (init.signal?.aborted) throw error;
    throw new TournamentApiError(0, "Unable to reach the tournament server. Please try again.");
  }
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status === 401 && authClient.getSnapshot() === session) authClient.logout();
    const failure = tournamentErrorSchema.safeParse(data);
    throw new TournamentApiError(response.status, failure.data?.message ?? "The tournament request failed.",
      failure.data?.fieldErrors);
  }
  try {
    return schema.parse(data);
  } catch {
    throw new TournamentApiError(502, "The server returned invalid tournament data.");
  }
}

function detailPath(id: string) {
  if (!tournamentParamsSchema.safeParse({ id }).success) {
    throw new TournamentApiError(400, "Invalid tournament ID.");
  }
  return tournamentPaths.detail(id);
}

export async function getTournaments(signal?: AbortSignal) {
  const list = await request(tournamentPaths.list, tournamentListSchema, { signal });
  return list.tournaments;
}

export async function getTournament(id: string, signal?: AbortSignal) {
  return request(detailPath(id), tournamentResponseSchema, { signal });
}

export async function createTournament(values: TournamentCreate) {
  return request(tournamentPaths.list, tournamentResponseSchema, {
    method: "POST", body: JSON.stringify(tournamentCreateSchema.parse(values)),
  });
}

export async function updateTournament(id: string, values: TournamentUpdate) {
  return request(detailPath(id), tournamentResponseSchema, {
    method: "PATCH", body: JSON.stringify(tournamentUpdateSchema.parse(values)),
  });
}
