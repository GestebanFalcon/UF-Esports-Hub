import { afterEach, describe, expect, mock, spyOn, test } from "bun:test";
import { matchPaths } from "@uf-esports-hub/shared";
import { apiUrl } from "../../src/config/api";
import { authClient } from "../../src/features/auth/client";
import {
  clearMatchResult,
  createMatch,
  getMatches,
  updateMatch,
  updateMatchResult,
} from "../../src/features/matches/api";

const user = {
  role: "manager" as const,
  id: "11111111-1111-4111-8111-111111111111",
  username: "Gator",
  email: "gator@example.test",
  createdAt: "2026-10-20T12:00:00Z",
  updatedAt: "2026-10-20T12:00:00Z",
};
const teamId = "22222222-2222-4222-8222-222222222222";
const matchId = "33333333-3333-4333-8333-333333333333";
const match = {
  id: matchId,
  teamId,
  opponent: "Rival Team",
  scheduledAt: "2026-12-01T18:00:00.000Z",
  location: "Online",
  notes: "",
  status: "scheduled" as const,
  result: null,
};

async function signIn() {
  const request = spyOn(globalThis, "fetch").mockResolvedValue(
    Response.json({
      user,
      accessToken: "test-token",
      tokenType: "Bearer",
      expiresIn: 900,
    }),
  );
  await authClient.login({ email: user.email, password: "password123" });
  request.mockClear();
  return request;
}

afterEach(() => {
  mock.restore();
  authClient.logout();
});

describe("match API integration", () => {
  test("lists matches using the documented UTC window and Bearer session", async () => {
    const request = await signIn();
    request.mockResolvedValueOnce(Response.json({ matches: [match] }));

    expect(await getMatches("2026-11-01T00:00:00.000Z", "2026-12-01T00:00:00.000Z")).toEqual([match]);

    const [url, options] = request.mock.calls[0]!;
    const parsedUrl = new URL(String(url));
    expect(parsedUrl.pathname).toBe(new URL(apiUrl(matchPaths.list)).pathname);
    expect(parsedUrl.searchParams.get("from")).toBe("2026-11-01T00:00:00.000Z");
    expect(parsedUrl.searchParams.get("to")).toBe("2026-12-01T00:00:00.000Z");
    expect(new Headers(options?.headers).get("Authorization")).toBe("Bearer test-token");
  });

  test("uses POST, PATCH, PUT, and DELETE on the documented match paths", async () => {
    const request = await signIn();
    request.mockResolvedValueOnce(Response.json(match));
    await createMatch({
      teamId,
      opponent: "Rival Team",
      scheduledAt: match.scheduledAt,
      location: "Online",
      notes: "",
    });
    expect(request.mock.calls[0]?.[1]?.method).toBe("POST");
    expect(String(request.mock.calls[0]?.[0])).toBe(apiUrl(matchPaths.list));

    request.mockResolvedValueOnce(Response.json({ ...match, opponent: "New Rival" }));
    await updateMatch(matchId, { opponent: "New Rival" });
    expect(request.mock.calls[1]?.[1]?.method).toBe("PATCH");
    expect(new URL(String(request.mock.calls[1]?.[0])).pathname).toBe(
      `${new URL(apiUrl(matchPaths.list)).pathname}/${matchId}`,
    );

    const completed = {
      ...match,
      status: "completed" as const,
      result: { teamScore: 2, opponentScore: 1 },
    };
    request.mockResolvedValueOnce(Response.json(completed));
    await updateMatchResult(matchId, { teamScore: 2, opponentScore: 1 });
    expect(request.mock.calls[2]?.[1]?.method).toBe("PUT");
    expect(new URL(String(request.mock.calls[2]?.[0])).pathname).toBe(
      `${new URL(apiUrl(matchPaths.list)).pathname}/${matchId}/result`,
    );
    expect(JSON.parse(request.mock.calls[2]?.[1]?.body as string)).toEqual({
      teamScore: 2,
      opponentScore: 1,
    });

    request.mockResolvedValueOnce(Response.json(match));
    await clearMatchResult(matchId);
    expect(request.mock.calls[3]?.[1]?.method).toBe("DELETE");
    expect(new URL(String(request.mock.calls[3]?.[0])).pathname).toBe(
      `${new URL(apiUrl(matchPaths.list)).pathname}/${matchId}/result`,
    );
  });

  test("rejects invalid windows, IDs, and score values before sending requests", async () => {
    const request = await signIn();
    await expect(
      getMatches("2026-01-01T00:00:00.000Z", "2026-05-01T00:00:00.000Z"),
    ).rejects.toThrow();
    await expect(updateMatchResult("not-a-uuid", { teamScore: 1, opponentScore: 0 }))
      .rejects.toMatchObject({ status: 400 });
    await expect(updateMatchResult(matchId, { teamScore: -1, opponentScore: 0 }))
      .rejects.toThrow();
    expect(request).not.toHaveBeenCalled();
  });
});
