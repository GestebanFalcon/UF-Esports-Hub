import { useCallback, useEffect, useState } from "react";
import { getTeam, getTeams } from "./api";

function useTeamQuery<T>(load: (signal?: AbortSignal) => Promise<T>, enabled: boolean) {
  const [data, setData] = useState<T | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    setData(null);
    setError(null);
    setIsLoading(true);
    void load(controller.signal).then((result) => {
      if (!controller.signal.aborted) setData(result);
    }).catch((failure: unknown) => {
      if (!controller.signal.aborted) {
        setError(failure instanceof Error ? failure : new Error("Unable to load teams."));
      }
    }).finally(() => {
      if (!controller.signal.aborted) setIsLoading(false);
    });
    return () => controller.abort();
  }, [load, enabled, attempt]);

  return { data, isLoading, error, retry: () => setAttempt((previous) => previous + 1) };
}

export function useTeams(enabled: boolean) {
  return useTeamQuery(getTeams, enabled);
}

export function useTeam(id: string, enabled: boolean) {
  const load = useCallback((signal?: AbortSignal) => getTeam(id, signal), [id]);
  return useTeamQuery(load, enabled);
}
