import { useEffect, useState } from "react";

export function useQuery<T>(load: (signal?: AbortSignal) => Promise<T>, enabled: boolean, failureMessage: string) {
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
        setError(failure instanceof Error ? failure : new Error(failureMessage));
      }
    }).finally(() => {
      if (!controller.signal.aborted) setIsLoading(false);
    });
    return () => controller.abort();
  }, [load, enabled, attempt, failureMessage]);

  return { data, isLoading, error, retry: () => setAttempt((previous) => previous + 1) };
}
