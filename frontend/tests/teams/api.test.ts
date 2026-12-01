import { afterEach, describe, expect, mock, spyOn, test } from "bun:test";
import { teamPaths, type TeamCreate } from "@uf-esports-hub/shared";
import { apiUrl } from "../../src/config/api";
import { authClient } from "../../src/features/auth/client";
import { createTeam, getTeam, getTeams, updateTeam } from "../../src/features/teams/api";

const user = {
  role: "player" as const,
  id: "11111111-1111-4111-8111-111111111111", username: "Gator", email: "gator@example.test",
  createdAt: "2026-10-20T12:00:00Z", updatedAt: "2026-10-20T12:00:00Z",
};
const team = {
  id: "22222222-2222-4222-8222-222222222222", managerId: user.id,
  name: " Gators ", game: " Valorant ", description: " Saved text ",
};
const login = { user, accessToken: "test-token", tokenType: "Bearer", expiresIn: 900 };

async function signIn() {
  const request = spyOn(globalThis, "fetch").mockResolvedValue(Response.json(login));
  await authClient.login({ email: user.email, password: "password123" });
  request.mockClear();
  return request;
}

afterEach(() => { mock.restore(); authClient.logout(); });

describe("team API integration", () => {
  test("list and detail use shared paths, the configured origin, and the current Bearer token", async () => {
    const request = await signIn();
    request.mockResolvedValueOnce(Response.json({ teams: [{ ...team, createdAt: "private" }] }));
    expect(await getTeams()).toEqual([team]);
    expect(String(request.mock.calls[0]![0])).toBe(apiUrl(teamPaths.list));
    request.mockResolvedValueOnce(Response.json(team));
    expect(await getTeam(team.id)).toEqual(team);
    expect(String(request.mock.calls[1]![0])).toBe(apiUrl(teamPaths.detail(team.id)));
    for (const [, init] of request.mock.calls) {
      expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer test-token");
    }
  });

  test("create and update validate writes and require a complete valid public response", async () => {
    const request = await signIn();
    request.mockResolvedValueOnce(Response.json(team));
    expect(await createTeam({ name: " Gators ", game: " Valorant ", description: " " })).toEqual(team);
    const [url, post] = request.mock.calls[0]!;
    expect(String(url)).toBe(apiUrl(teamPaths.list));
    expect(post?.method).toBe("POST");
    expect(JSON.parse(post?.body as string)).toEqual({ name: "Gators", game: "Valorant", description: "" });
    request.mockResolvedValueOnce(Response.json(team));
    await updateTeam(team.id, { description: " New " });
    const [patchUrl, patch] = request.mock.calls[1]!;
    expect(String(patchUrl)).toBe(apiUrl(teamPaths.detail(team.id)));
    expect(patch?.method).toBe("PATCH");
    expect(JSON.parse(patch?.body as string)).toEqual({ description: "New" });
    request.mockResolvedValue(Response.json({ id: team.id }));
    await expect(createTeam({ name: "Gators", game: "Valorant", description: "" })).rejects.toMatchObject({ status: 502 });
  });

  test("signed-out and expired sessions do not send requests", async () => {
    const request = spyOn(globalThis, "fetch").mockRejectedValue(new Error("Unexpected request"));
    await expect(getTeams()).rejects.toMatchObject({ status: 401 });
    expect(request).not.toHaveBeenCalled();
    request.mockRestore();
    const signedIn = await signIn();
    spyOn(Date, "now").mockReturnValue(authClient.getSnapshot()!.expiresAt);
    await expect(getTeam(team.id)).rejects.toMatchObject({ status: 401 });
    expect(signedIn).not.toHaveBeenCalled();
  });

  test("401 clears the rejected session while 404 preserves it for retry", async () => {
    const request = await signIn();
    request.mockResolvedValueOnce(Response.json({ message: "Team not found." }, { status: 404 }));
    await expect(getTeam(team.id)).rejects.toMatchObject({ status: 404 });
    expect(authClient.getSnapshot()).not.toBeNull();
    request.mockResolvedValueOnce(Response.json({}, { status: 401 }));
    await expect(getTeams()).rejects.toMatchObject({ status: 401 });
    expect(authClient.getSnapshot()).toBeNull();
  });

  test("a late 401 cannot log out a newer session", async () => {
    const request = await signIn();
    let finish!: (response: Response) => void;
    request.mockReturnValueOnce(new Promise<Response>(resolve => { finish = resolve; }));
    const pending = getTeams();
    request.mockResolvedValueOnce(Response.json({ ...login, accessToken: "new-token" }));
    await authClient.login({ email: user.email, password: "password123" });
    finish(Response.json({}, { status: 401 }));
    await expect(pending).rejects.toMatchObject({ status: 401 });
    expect(authClient.getSnapshot()?.accessToken).toBe("new-token");
  });

  test("invalid IDs and protected writes are rejected before sending a request", async () => {
    const request = await signIn();
    await expect(getTeam("bad/id")).rejects.toMatchObject({ status: 400 });
    await expect(updateTeam(team.id, {})).rejects.toThrow();
    await expect(createTeam({ name: "Gators", game: "Valorant", description: "", managerId: user.id } as TeamCreate)).rejects.toThrow();
    expect(request).not.toHaveBeenCalled();
  });

  test("server field errors, non-JSON errors, and malformed collections remain failures", async () => {
    const request = await signIn();
    request.mockResolvedValueOnce(Response.json({ message: "Invalid team", fieldErrors: { name: ["Unavailable"] } }, { status: 400 }));
    await expect(createTeam({ name: "Gators", game: "Valorant", description: "" })).rejects.toMatchObject({
      status: 400, fieldErrors: { name: ["Unavailable"] },
    });
    request.mockResolvedValueOnce(new Response("proxy error", { status: 503 }));
    await expect(getTeams()).rejects.toMatchObject({ status: 503 });
    request.mockResolvedValueOnce(Response.json([]));
    await expect(getTeams()).rejects.toMatchObject({ status: 502 });
  });
});
