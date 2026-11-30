import {
  matchCreateSchema,
  matchErrorSchema,
  matchListQuerySchema,
  matchListSchema,
  matchParamsSchema,
  matchPaths,
  matchResponseSchema,
  matchResultUpdateSchema,
  matchUpdateSchema,
  type Match,
  type MatchCreate,
  type MatchList,
  type MatchResultUpdate,
  type MatchUpdate,
} from "@uf-esports-hub/shared";

import { apiUrl } from "../../config/api";
import { authClient } from "../auth/client";

export class MatchApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public fieldErrors: Record<string, string[]> = {},
  ) {
    super(message);
    this.name = "MatchApiError";
  }
}

// Send match information to the backend.
async function requestMatch<T>(
  path: string,
  schema: { parse(value: unknown): T },
  method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE",
  body?: MatchCreate | MatchUpdate | MatchResultUpdate,
  signal?: AbortSignal,
): Promise<T> {
  const session = authClient.getSnapshot();

  // Make sure the user is logged in.
  if (!session || session.expiresAt <= Date.now()) {
    authClient.logout();
    throw new MatchApiError(401, "Please log in to manage matches.");
  }

  let response: Response;

  try {
    response = await fetch(apiUrl(path as `/api/${string}`), {
      method,
      headers: {
        Accept: "application/json",
        Authorization: `${session.tokenType} ${session.accessToken}`,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal,
    });
  } catch (error) {
    if (signal?.aborted) {
      throw error;
    }

    throw new MatchApiError(
      0,
      "Unable to contact the match server. Please try again.",
    );
  }

  const data: unknown = await response.json().catch(() => null);

  // Handle unsuccessful requests.
  if (!response.ok) {
    if (
      response.status === 401 &&
      authClient.getSnapshot() === session
    ) {
      authClient.logout();
    }

    const error = matchErrorSchema.safeParse(data);

    throw new MatchApiError(
      response.status,
      error.success
        ? error.data.message
        : "The match request failed. Please try again.",
      error.success ? error.data.fieldErrors : undefined,
    );
  }

  // Make sure the backend returned valid match information.
  try {
    return schema.parse(data);
  } catch {
    throw new MatchApiError(
      502,
      "The server returned invalid match information.",
    );
  }
}

// Load matches within one documented calendar window.
export async function getMatches(
  from: string,
  to: string,
  signal?: AbortSignal,
): Promise<Match[]> {
  const query = matchListQuerySchema.parse({ from, to });
  const search = new URLSearchParams({
    from: query.from,
    to: query.to,
  });
  const response = await requestMatch<MatchList>(
    `${matchPaths.list}?${search.toString()}`,
    matchListSchema,
    "GET",
    undefined,
    signal,
  );

  return response.matches;
}

// Create a new match.
export async function createMatch(values: MatchCreate): Promise<Match> {
  const validated = matchCreateSchema.parse(values);

  return requestMatch(
    matchPaths.list,
    matchResponseSchema,
    "POST",
    validated,
  );
}

// Replace both scores and mark the match completed.
export async function updateMatchResult(
  matchId: string,
  values: MatchResultUpdate,
): Promise<Match> {
  const parsedId = matchParamsSchema.safeParse({ id: matchId });

  if (!parsedId.success) {
    throw new MatchApiError(400, "Invalid match ID.");
  }

  const validated = matchResultUpdateSchema.parse(values);

  return requestMatch(
    matchPaths.result(parsedId.data.id),
    matchResponseSchema,
    "PUT",
    validated,
  );
}

// Clear the result and return the match to scheduled status.
export async function clearMatchResult(matchId: string): Promise<Match> {
  const parsedId = matchParamsSchema.safeParse({ id: matchId });

  if (!parsedId.success) {
    throw new MatchApiError(400, "Invalid match ID.");
  }

  return requestMatch(
    matchPaths.result(parsedId.data.id),
    matchResponseSchema,
    "DELETE",
  );
}

// Update an existing match.
export async function updateMatch(
  matchId: string,
  values: MatchUpdate,
): Promise<Match> {
  const parsedId = matchParamsSchema.safeParse({ id: matchId });

  if (!parsedId.success) {
    throw new MatchApiError(400, "Invalid match ID.");
  }

  const validated = matchUpdateSchema.parse(values);

  return requestMatch(
    matchPaths.detail(parsedId.data.id),
    matchResponseSchema,
    "PATCH",
    validated,
  );
}