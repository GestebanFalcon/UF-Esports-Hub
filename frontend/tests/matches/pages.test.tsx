import { afterEach, expect, mock, spyOn, test } from "bun:test";
import { fireEvent, cleanup, render, screen, waitFor } from "@testing-library/react";
import type { Match, MatchResultUpdate, MatchUpdate } from "@uf-esports-hub/shared";
import { SiteHeader } from "../../src/components/layout/SiteHeader";
import { authClient } from "../../src/features/auth/client";
import { MatchList } from "../../src/features/matches/components/MatchList";
import { MatchesPage } from "../../src/pages/MatchesPage";

const manager = {
  role: "manager" as const,
  id: "11111111-1111-4111-8111-111111111111",
  username: "Gator",
  email: "gator@example.test",
  createdAt: "2026-10-20T12:00:00Z",
  updatedAt: "2026-10-20T12:00:00Z",
};
const ownedTeam = {
  id: "22222222-2222-4222-8222-222222222222",
  managerId: manager.id,
  name: "Gator Gaming",
  game: "Valorant",
  description: "",
};
const otherTeam = {
  ...ownedTeam,
  id: "44444444-4444-4444-8444-444444444444",
  managerId: "55555555-5555-4555-8555-555555555555",
  name: "Other Team",
};
const matches: Match[] = [
  {
    id: "33333333-3333-4333-8333-333333333333",
    teamId: ownedTeam.id,
    opponent: "Campus Rivals",
    scheduledAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    location: "Online",
    notes: "Bring headsets",
    status: "scheduled",
    result: null,
  },
  {
    id: "66666666-6666-4666-8666-666666666666",
    teamId: otherTeam.id,
    opponent: "Another Rival",
    scheduledAt: new Date(Date.now() - 60 * 60 * 1000).toISOString(),
    location: "Campus",
    notes: "",
    status: "completed",
    result: { teamScore: 1, opponentScore: 2 },
  },
];

afterEach(() => {
  cleanup();
  mock.restore();
  authClient.logout();
});

test("the Matches navigation link is available to managers and active on match routes", () => {
  const request = spyOn(globalThis, "fetch").mockResolvedValue(
    Response.json({
      user: manager,
      accessToken: "test-token",
      tokenType: "Bearer",
      expiresIn: 900,
    }),
  );
  return authClient.login({ email: manager.email, password: "password123" }).then(() => {
    render(
      <SiteHeader
        pathname="/matches/create"
        session={authClient.getSnapshot()}
        onLogout={() => {}}
      />,
    );
    const link = screen.getByRole("link", { name: "Matches" });
    expect(link.getAttribute("href")).toBe("/matches");
    expect(link.getAttribute("aria-current")).toBe("page");
    request.mockRestore();
  });
});

test("the matches page loads its team list and both documented time windows", async () => {
  const request = spyOn(globalThis, "fetch").mockResolvedValue(
    Response.json({
      user: manager,
      accessToken: "test-token",
      tokenType: "Bearer",
      expiresIn: 900,
    }),
  );
  await authClient.login({ email: manager.email, password: "password123" });
  request.mockClear();
  request.mockResolvedValueOnce(Response.json({ teams: [ownedTeam] }));
  request.mockResolvedValueOnce(Response.json({ matches: [matches[1]] }));
  request.mockResolvedValueOnce(Response.json({ matches: [matches[0]] }));

  render(
    <MatchesPage session={authClient.getSnapshot()} ready />,
  );

  expect(await screen.findByText("Gator Gaming vs. Campus Rivals")).toBeTruthy();
  expect(screen.getByRole("heading", { name: "Past matches" })).toBeTruthy();
  expect(request).toHaveBeenCalledTimes(3);
  expect(screen.getByRole("button", { name: "Edit match" })).toBeTruthy();
});

test("a manager only gets edit and result controls for matches on their own teams", () => {
  render(
    <MatchList
      matches={matches}
      teams={[ownedTeam, otherTeam]}
      managerId={manager.id}
      isManager
      onUpdate={async () => {}}
      onSaveResult={async () => {}}
      onClearResult={async () => {}}
    />,
  );

  expect(screen.getByRole("heading", { name: "Upcoming matches" })).toBeTruthy();
  expect(screen.getByRole("heading", { name: "Past matches" })).toBeTruthy();
  expect(screen.getByText("Gator Gaming vs. Campus Rivals")).toBeTruthy();
  expect(screen.getByText("Other Team vs. Another Rival")).toBeTruthy();
  expect(screen.getAllByRole("button", { name: "Edit match" })).toHaveLength(1);
  expect(screen.getAllByRole("button", { name: "Enter result" })).toHaveLength(1);
  expect(screen.queryByRole("button", { name: "Clear result to edit match" })).toBeNull();
});

test("manager can edit match details and enter an opposing team score", async () => {
  const updates: Array<[string, MatchUpdate]> = [];
  const results: Array<[string, MatchResultUpdate]> = [];

  render(
    <MatchList
      matches={[matches[0]!]}
      teams={[ownedTeam]}
      managerId={manager.id}
      isManager
      onUpdate={async (id, values) => { updates.push([id, values]); }}
      onSaveResult={async (id, values) => { results.push([id, values]); }}
      onClearResult={async () => {}}
    />,
  );

  fireEvent.click(screen.getByRole("button", { name: "Edit match" }));
  fireEvent.change(screen.getByLabelText("Opposing Team *"), {
    target: { value: "New Opponent" },
  });
  fireEvent.change(screen.getByLabelText("Location"), {
    target: { value: "Room 12" },
  });
  const timeInput = screen.getByLabelText("Date and Time *") as HTMLInputElement;
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

  await waitFor(() => expect(updates).toHaveLength(1));
  expect(updates[0]?.[0]).toBe(matches[0]!.id);
  expect(updates[0]?.[1]).toMatchObject({
    opponent: "New Opponent",
    location: "Room 12",
    scheduledAt: new Date(timeInput.value).toISOString(),
  });

  fireEvent.click(screen.getByRole("button", { name: "Enter result" }));
  fireEvent.change(screen.getByLabelText("Gator Gaming score"), {
    target: { value: "2" },
  });
  fireEvent.change(screen.getByLabelText("Campus Rivals score"), {
    target: { value: "1" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Save result" }));

  await waitFor(() => expect(results).toHaveLength(1));
  expect(results[0]?.[0]).toBe(matches[0]!.id);
  expect(results[0]?.[1]).toEqual({
    teamScore: 2,
    opponentScore: 1,
  });
});

test("a completed match must have its result cleared before schedule edits", async () => {
  const completedMatch = {
    ...matches[1]!,
    teamId: ownedTeam.id,
  };
  const confirm = spyOn(window, "confirm").mockReturnValue(true);
  let clearCount = 0;

  render(
    <MatchList
      matches={[completedMatch]}
      teams={[ownedTeam]}
      managerId={manager.id}
      isManager
      onUpdate={async () => {}}
      onSaveResult={async () => {}}
      onClearResult={async () => { clearCount += 1; }}
    />,
  );

  fireEvent.click(screen.getByRole("button", { name: "Clear result to edit match" }));
  expect(confirm).toHaveBeenCalled();
  await waitFor(() => expect(clearCount).toBe(1));
  expect(await screen.findByLabelText("Opposing Team *")).toBeTruthy();
});
