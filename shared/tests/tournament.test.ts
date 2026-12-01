import { expect, test } from "bun:test";
import { tournamentErrorSchema, tournamentParamsSchema, tournamentPaths } from "../src/index";

test("tournament routes escape IDs and validate UUID parameters", () => {
  const id = "75000000-0000-4000-8000-000000000001";
  expect(tournamentPaths.list).toBe("/api/tournaments");
  expect(tournamentPaths.detail(id)).toBe(`/api/tournaments/${id}`);
  expect(tournamentPaths.detail("a/b")).toBe("/api/tournaments/a%2Fb");
  expect(tournamentParamsSchema.parse({ id })).toEqual({ id });
  expect(tournamentParamsSchema.safeParse({ id: "invalid" }).success).toBe(false);
  expect(tournamentParamsSchema.safeParse({ id, role: "manager" }).success).toBe(false);
});

test("validation errors can identify the fields a user needs to correct", () => {
  const error = { message: "Invalid tournament", fieldErrors: { name: ["Required"] } };
  expect(tournamentErrorSchema.parse(error)).toEqual(error);
  expect(tournamentErrorSchema.parse({ message: "Tournament not found" }))
    .toEqual({ message: "Tournament not found" });
});
