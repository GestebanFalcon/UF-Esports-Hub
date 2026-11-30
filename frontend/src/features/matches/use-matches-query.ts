import { useCallback, useEffect, useState } from "react";
import { matchListMaxDays, type Match } from "@uf-esports-hub/shared";
import { getMatches } from "./api";

function useMatchQuery(
  load: (signal?: AbortSignal) => Promise<Match[]>,
  enabled: boolean,
) {
  const [data, setData] = useState<Match[] | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!enabled) return;

    const controller = new AbortController();
    setError(null);
    setIsLoading(true);

    void load(controller.signal)
      .then((matches) => {
        if (!controller.signal.aborted) setData(matches);
      })
      .catch((failure: unknown) => {
        if (!controller.signal.aborted) {
          setError(
            failure instanceof Error
              ? failure
              : new Error("Unable to load matches."),
          );
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false);
      });

    return () => controller.abort();
  }, [load, enabled, attempt]);

  return {
    data,
    isLoading,
    error,
    retry: () => setAttempt((previous) => previous + 1),
  };
}

export function useMatches(enabled: boolean) {
  const load = useCallback(async (signal?: AbortSignal) => {
    const now = Date.now();
    const windowMs = matchListMaxDays * 24 * 60 * 60 * 1000;
    const from = new Date(now - windowMs).toISOString();
    const current = new Date(now).toISOString();
    const to = new Date(now + windowMs).toISOString();
    const [pastMatches, upcomingMatches] = await Promise.all([
      getMatches(from, current, signal),
      getMatches(current, to, signal),
    ]);

    return [...pastMatches, ...upcomingMatches].sort(
      (left, right) =>
        Date.parse(left.scheduledAt) - Date.parse(right.scheduledAt),
    );
  }, []);

  return useMatchQuery(load, enabled);
}
