import { afterEach, expect, mock, spyOn, test } from "bun:test";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { toTournamentSummary, type UserRole } from "@uf-esports-hub/shared";
import { App } from "../../src/app/App";
import { authClient } from "../../src/features/auth/client";

const owner = "70000000-0000-4000-8000-000000000001";
const other = "70000000-0000-4000-8000-000000000002";
const event = {
  id: "75000000-0000-4000-8000-000000000001", organizerId: owner,
  name: "Gator Open", game: "Valorant", location: "Online", description: "Single elimination",
  startsAt: "2027-01-10T16:00:00.125Z", endsAt: "2027-01-10T18:00:00.000Z", status: "upcoming",
};
const detailPath = `/tournaments/${event.id}`;
type Handler = (method: string, path: string, init?: RequestInit) => Response | Promise<Response>;

afterEach(() => {
  cleanup();
  authClient.logout();
  mock.restore();
  window.history.replaceState({}, "", "/");
});

async function visit(path: string, role: UserRole, handle: Handler, id = owner) {
  const user = { id, role, username: "Gator", email: "gator@example.test", createdAt: event.startsAt, updatedAt: event.startsAt };
  const token = "fixture-token";
  window.sessionStorage.setItem("uf-esports-hub.auth", JSON.stringify({
    accessToken: token, tokenType: "Bearer", expiresAt: Date.now() + 600_000,
  }));
  const request = async (url: RequestInfo | URL, init?: RequestInit) => {
    expect(new Headers(init?.headers).get("Authorization")).toBe(`Bearer ${token}`);
    const path = new URL(String(url)).pathname;
    if (path === "/api/auth/me") return Response.json({ user });
    return handle(init?.method ?? "GET", path, init);
  };
  spyOn(globalThis, "fetch").mockImplementation(Object.assign(request, { preconnect: fetch.preconnect }));
  window.history.replaceState({}, "", path);
  await act(async () => { render(<App />); });
}

function change(name: string, value: string) {
  fireEvent.change(screen.getByLabelText(name), { target: { value } });
}

test("signed-out direct routes offer login without fetching tournament data", async () => {
  const fetch = spyOn(globalThis, "fetch");
  window.history.replaceState({}, "", detailPath + "/edit");
  await act(async () => { render(<App />); });
  expect(screen.getByRole("link", { name: "Log in to view tournaments" })).toBeTruthy();
  expect(screen.queryByRole("link", { name: "Tournaments" })).toBeNull();
  expect(fetch).not.toHaveBeenCalled();
});

test("player browsing groups the API snapshot at the exact start and end boundaries", async () => {
  const now = new Date(event.startsAt);
  const active = { ...event, startsAt: now, endsAt: new Date(event.endsAt), createdAt: now, updatedAt: now };
  const completed = { ...active, id: other, name: "Earlier cup", startsAt: new Date(now.getTime() - 1000), endsAt: now };
  const upcoming = { ...active, id: owner, name: "Next cup", startsAt: new Date(now.getTime() + 1) };
  await visit("/tournaments", "player", (method, path) => {
    expect([method, path]).toEqual(["GET", "/api/tournaments"]);
    return Response.json({ tournaments: [active, upcoming, completed].map((row) => toTournamentSummary(row, now)) });
  });
  const live = screen.getByRole("region", { name: "Upcoming and in progress" });
  expect(within(live).getAllByRole("link").map((link) => link.textContent)).toEqual(["Gator Open", "Next cup"]);
  expect(within(live).getByText("In progress")).toBeTruthy();
  expect(within(live).getByText("Upcoming")).toBeTruthy();
  const history = screen.getByRole("region", { name: "Completed tournaments" });
  expect(within(history).getByText("Completed")).toBeTruthy();
  expect(within(history).getByRole("link").getAttribute("href")).toBe(`/tournaments/${other}`);
  expect(screen.getByRole("link", { name: "Tournaments" }).getAttribute("aria-current")).toBe("page");
  expect(screen.queryByRole("link", { name: "Create tournament" })).toBeNull();
});

test("a manager publishes local input as UTC and lands on the persisted detail", async () => {
  let posted: Record<string, string> = {};
  await visit("/tournaments/create", "manager", (method, path, init) => {
    if (method === "POST") {
      expect(path).toBe("/api/tournaments");
      posted = JSON.parse(String(init?.body));
      return Response.json({ ...event, ...posted }, { status: 201 });
    }
    expect(path).toBe("/api" + detailPath);
    return Response.json({ ...event, ...posted });
  });
  change("Tournament name", " Gator Open ");
  change("Game", "Valorant");
  change("Starts (local time)", "2027-01-10T11:00");
  change("Ends (local time)", "2027-01-10T13:00");
  fireEvent.click(screen.getByRole("button", { name: "Publish tournament" }));
  expect(await screen.findByRole("heading", { name: "Gator Open" })).toBeTruthy();
  expect(posted).toEqual({
    name: "Gator Open", game: "Valorant", location: "", description: "",
    startsAt: new Date("2027-01-10T11:00").toISOString(), endsAt: new Date("2027-01-10T13:00").toISOString(),
  });
  expect(window.location.pathname).toBe(detailPath);
  expect(screen.getByRole("link", { name: "Edit tournament" }).getAttribute("href")).toBe(detailPath + "/edit");
});

test("the organizer can clear location while preserving exact saved dates and other fields", async () => {
  let saved = { ...event };
  let patch: unknown;
  await visit(detailPath + "/edit", "manager", (method, path, init) => {
    expect(path).toBe("/api" + detailPath);
    if (method === "PATCH") {
      patch = JSON.parse(String(init?.body));
      saved = { ...saved, ...patch as object };
    }
    return Response.json(saved);
  });
  expect((screen.getByLabelText("Location (optional)") as HTMLInputElement).value).toBe("Online");
  change("Location (optional)", "");
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  expect(await screen.findByRole("heading", { name: "Gator Open" })).toBeTruthy();
  expect(patch).toEqual({ location: "" });
  expect(screen.queryByText("Location")).toBeNull();
  expect(screen.getByText("Single elimination")).toBeTruthy();
  expect(document.querySelector("time")?.dateTime).toBe(event.startsAt);
});

test("another manager can read detail but cannot edit through a direct link", async () => {
  await visit(detailPath, "manager", () => Response.json(event), other);
  expect(screen.getByText("Online")).toBeTruthy();
  expect(screen.queryByRole("link", { name: "Edit tournament" })).toBeNull();
  await act(async () => {
    window.history.pushState({}, "", detailPath + "/edit");
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
  expect(screen.getByRole("alert").textContent).toContain("Only the organizer");
  expect(screen.queryByRole("button", { name: "Save changes" })).toBeNull();
});

test("failed saves retain the draft and link field errors to the affected input", async () => {
  await visit(detailPath + "/edit", "manager", (method) => method === "GET" ? Response.json(event) :
    Response.json({ message: "Invalid tournament", fieldErrors: { name: ["Choose a shorter name"] } }, { status: 400 }));
  change("Tournament name", "My draft");
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  expect(await screen.findByRole("alert")).toBeTruthy();
  const field = screen.getByLabelText("Tournament name") as HTMLInputElement;
  expect(field.value).toBe("My draft");
  expect(document.getElementById(field.getAttribute("aria-describedby")!)?.textContent).toBe("Choose a shorter name");
});

test("a demotion during editing disables further writes and leaves the draft readable", async () => {
  await visit(detailPath + "/edit", "manager", (method) => method === "GET" ? Response.json(event) :
    Response.json({ message: "Manager role required" }, { status: 403 }));
  change("Tournament name", "My unsaved name");
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  expect(await screen.findByText("Manager role required")).toBeTruthy();
  expect((screen.getByLabelText("Tournament name") as HTMLInputElement).value).toBe("My unsaved name");
  expect((screen.getByRole("button", { name: "Save changes" }) as HTMLButtonElement).disabled).toBe(true);
});

test("a 401 on save returns the expired session to the sign-in state", async () => {
  await visit(detailPath + "/edit", "manager", (method) => method === "GET" ? Response.json(event) :
    Response.json({ message: "Session expired" }, { status: 401 }));
  change("Game", "Rocket League");
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  expect(await screen.findByRole("heading", { name: "Sign in required" })).toBeTruthy();
  expect(authClient.getSnapshot()).toBeNull();
});

test("a list request can be retried and distinguishes loading, failure, and an empty response", async () => {
  let finish!: (value: Response) => void;
  let attempts = 0;
  await visit("/tournaments", "manager", () => ++attempts === 1 ? new Promise(resolve => { finish = resolve; })
    : Response.json({ tournaments: [] }));
  expect(screen.getByRole("status").textContent).toContain("Loading tournaments");
  await act(async () => { finish(Response.json({}, { status: 500 })); });
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByText("No tournaments have been published yet.")).toBeTruthy();
  expect(screen.getByRole("link", { name: "Create tournament" })).toBeTruthy();
});

test("a missing detail gets its own state", async () => {
  await visit(detailPath, "player", () => Response.json({ message: "Tournament not found" }, { status: 404 }));
  expect(screen.getByRole("heading", { name: "Tournament not found" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
});

test("an invalid reschedule shows an end-time error before sending a PATCH", async () => {
  const methods: string[] = [];
  await visit(detailPath + "/edit", "manager", method => {
    methods.push(method);
    return Response.json(event);
  });
  change("Ends (local time)", "2027-01-08T08:00");
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  expect(await screen.findByText("End must be later than start")).toBeTruthy();
  expect(screen.getByLabelText("Ends (local time)").getAttribute("aria-invalid")).toBe("true");
  expect(methods).toEqual(["GET"]);
});

test("a player opening the create URL cannot submit a tournament", async () => {
  const request = mock(() => Response.json({}));
  await visit("/tournaments/create", "player", request);
  expect(screen.getByRole("alert").textContent).toContain("Only organizing managers");
  expect(screen.queryByRole("button", { name: "Publish tournament" })).toBeNull();
  expect(request).not.toHaveBeenCalled();
});
