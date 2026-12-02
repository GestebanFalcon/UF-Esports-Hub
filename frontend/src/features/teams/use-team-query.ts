import { useCallback } from "react";
import { useQuery } from "../../hooks/use-query";
import { getTeam, getTeams } from "./api";

export function useTeams(enabled: boolean) {
  return useQuery(getTeams, enabled, "Unable to load teams.");
}

export function useTeam(id: string, enabled: boolean) {
  const load = useCallback((signal?: AbortSignal) => getTeam(id, signal), [id]);
  return useQuery(load, enabled, "Unable to load teams.");
}
