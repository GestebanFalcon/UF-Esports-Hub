import {
  teamCreateSchema,
  teamUpdateSchema,
  teamParamsSchema,
  teamPaths,
  teamResponseSchema,
  teamListSchema,
  teamErrorSchema,
  type Team,
  type TeamCreate,
  type TeamUpdate,
} from "@uf-esports-hub/shared";
import { apiUrl } from "../../config/api";
import { authClient } from "../auth/client";

export class TeamApiError extends Error {
  constructor(public status: number, message: string, public fieldErrors: Record<string, string[]> = {}) {
    super(message);
  }
}

async function requestTeam<T>(
  path: `/api/${string}`,
  schema: { parse(value: unknown): T },
  method: "GET" | "POST" | "PATCH" = "GET",
  body?: TeamCreate | TeamUpdate,
  signal?: AbortSignal,
): Promise<T> {
  const session = authClient.getSnapshot();
  if (!session || session.expiresAt <= Date.now()) {
    authClient.logout();
    throw new TeamApiError(401, "Sign in to view teams.");
  }
  let response: Response;
  try {
    response = await fetch(apiUrl(path), {
      method,
      signal,
      headers: {
        Accept: "application/json",
        Authorization: `${session.tokenType} ${session.accessToken}`,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new TeamApiError(0, "Unable to contact the team server. Please try again.");
  }
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status === 401 && authClient.getSnapshot() === session) authClient.logout();
    const failure = teamErrorSchema.safeParse(payload);
    throw new TeamApiError(
      response.status,
      failure.success ? failure.data.message : "The team request failed. Please try again.",
      failure.success ? failure.data.fieldErrors : undefined,
    );
  }
  try {
    return schema.parse(payload);
  } catch {
    throw new TeamApiError(502, "The server returned invalid team data.");
  }
}

function parseTeamId(id: string): string {
  const parsed = teamParamsSchema.safeParse({ id });
  if (!parsed.success) throw new TeamApiError(400, "Invalid team ID.");
  return parsed.data.id;
}

export async function getTeams(signal?: AbortSignal): Promise<Team[]> {
  const result = await requestTeam(teamPaths.list, teamListSchema, "GET", undefined, signal);
  return result.teams;
}

export async function getTeam(id: string, signal?: AbortSignal): Promise<Team> {
  return requestTeam(teamPaths.detail(parseTeamId(id)), teamResponseSchema, "GET", undefined, signal);
}

export async function createTeam(values: TeamCreate): Promise<Team> {
  return requestTeam(teamPaths.list, teamResponseSchema, "POST", teamCreateSchema.parse(values));
}

export async function updateTeam(id: string, values: TeamUpdate): Promise<Team> {
  return requestTeam(teamPaths.detail(parseTeamId(id)), teamResponseSchema, "PATCH", teamUpdateSchema.parse(values));
}
