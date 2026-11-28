import { afterEach, expect, mock, spyOn, test } from "bun:test";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { authClient } from "../../src/features/auth/client";
import { TeamsPage } from "../../src/pages/TeamsPage";
import { TeamDetailsPage } from "../../src/pages/TeamDetailsPage";

const user = {
  id: "11111111-1111-4111-8111-111111111111", username: "Gator", email: "gator@example.test",
  createdAt: "2026-10-20T12:00:00Z", updatedAt: "2026-10-20T12:00:00Z",
};
const team = {
  id: "22222222-2222-4222-8222-222222222222", managerId: user.id,
  name: "Gator Gaming", game: "Valorant", description: "Campus team",
};

async function signIn() {
  const request = spyOn(globalThis, "fetch").mockResolvedValueOnce(Response.json({
    user, accessToken: "test-token", tokenType: "Bearer", expiresIn: 900,
  }));
  await authClient.login({ email: user.email, password: "password123" });
  request.mockClear();
  return request;
}

afterEach(() => { cleanup(); mock.restore(); authClient.logout(); });

test("team browsing shows loading and then server data", async () => {
  const request = await signIn();
  let finish!: (response: Response) => void;
  request.mockReturnValueOnce(new Promise<Response>(resolve => { finish = resolve; }));
  render(<TeamsPage session={authClient.getSnapshot()} ready />);
  expect(screen.getByRole("status").textContent).toContain("Loading teams");
  await act(async () => { finish(Response.json({ teams: [team] })); });
  expect(await screen.findByRole("heading", { name: team.name })).toBeTruthy();
  expect(screen.getByRole("link", { name: "View Team Details" }).getAttribute("href")).toBe(`/teams/${team.id}`);
});

test("failed team browsing can retry without inventing an empty result", async () => {
  const request = await signIn();
  request.mockResolvedValueOnce(Response.json({ message: "Temporary failure" }, { status: 503 }));
  render(<TeamsPage session={authClient.getSnapshot()} ready />);
  expect((await screen.findByRole("alert")).textContent).toContain("Temporary failure");
  expect(screen.queryByText("No teams available yet")).toBeNull();
  request.mockResolvedValueOnce(Response.json({ teams: [] }));
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByRole("heading", { name: "No teams available yet" })).toBeTruthy();
});

test("a team 404 displays the missing state", async () => {
  const request = await signIn();
  request.mockResolvedValueOnce(Response.json({ message: "Team not found." }, { status: 404 }));
  render(<TeamDetailsPage teamId={team.id} session={authClient.getSnapshot()} ready />);
  expect(await screen.findByRole("heading", { name: "Team not found" })).toBeTruthy();
});

test("team detail failures retain a retry action", async () => {
  const request = await signIn();
  request.mockResolvedValueOnce(Response.json({}, { status: 500 }));
  render(<TeamDetailsPage teamId={team.id} session={authClient.getSnapshot()} ready />);
  expect(await screen.findByRole("heading", { name: "Could not load team" })).toBeTruthy();
  request.mockResolvedValueOnce(Response.json(team));
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByRole("heading", { name: team.name })).toBeTruthy();
});

test("logging out hides previously loaded team data", async () => {
  const request = await signIn();
  request.mockResolvedValueOnce(Response.json({ teams: [team] }));
  const page = render(<TeamsPage session={authClient.getSnapshot()} ready />);
  expect(await screen.findByRole("heading", { name: team.name })).toBeTruthy();
  authClient.logout();
  page.rerender(<TeamsPage session={null} ready />);
  expect(screen.getByRole("heading", { name: "Sign in required" })).toBeTruthy();
  expect(screen.queryByRole("heading", { name: team.name })).toBeNull();
});

test("a response for an old team route cannot overwrite the current team", async () => {
  const request = await signIn();
  let finishOld!: (response: Response) => void;
  request.mockReturnValueOnce(new Promise<Response>(resolve => { finishOld = resolve; }));
  const page = render(<TeamDetailsPage teamId={team.id} session={authClient.getSnapshot()} ready />);
  const nextTeam = { ...team, id: "33333333-3333-4333-8333-333333333333", name: "Second team" };
  request.mockResolvedValueOnce(Response.json(nextTeam));
  page.rerender(<TeamDetailsPage teamId={nextTeam.id} session={authClient.getSnapshot()} ready />);
  expect(await screen.findByRole("heading", { name: nextTeam.name })).toBeTruthy();
  await act(async () => { finishOld(Response.json(team)); });
  expect(screen.queryByRole("heading", { name: team.name })).toBeNull();
});
