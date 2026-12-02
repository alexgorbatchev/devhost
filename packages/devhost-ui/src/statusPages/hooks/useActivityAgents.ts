import { useEffect, useState } from "react";
import { runningAgentsResponseSchema, type RunningAgent } from "../../devtools/shared/readRunningAgents";

const REFRESH_MS = 10_000;

interface IActivityAgentsView {
  agents: ReadonlyMap<string, RunningAgent>;
  /** The first scan has answered, or failed: until then, no agents means none known yet, not none running. */
  isLoaded: boolean;
}

/**
 * The agents in the checkout, by `harness:pid`. Agents that stop stay listed, so their earlier events keep their
 * names. Refreshes only while the page is visible, because each scan covers every agent on the machine.
 */
export function useActivityAgents(agentsURL: string): IActivityAgentsView {
  const [agents, setAgents] = useState<ReadonlyMap<string, RunningAgent>>(new Map());
  const [isLoaded, setIsLoaded] = useState(false);
  useEffect(() => {
    const lifetime = new AbortController();
    const refresh = async (): Promise<void> => {
      if (document.visibilityState !== "visible") return;
      const response = await fetch(agentsURL, { signal: lifetime.signal });
      if (!response.ok) return;
      const { agents: current } = runningAgentsResponseSchema.parse(await response.json());
      setAgents((known) => new Map([...known, ...current.map((agent) => [agent.key, agent] as const)]));
    };
    const refreshQuietly = (): void => {
      refresh()
        .catch(() => {
          // Names are a convenience: a failed scan keeps the last ones, and the next refresh retries.
        })
        .finally(() => {
          if (!lifetime.signal.aborted) setIsLoaded(true);
        });
    };
    refreshQuietly();
    const interval = setInterval(refreshQuietly, REFRESH_MS);
    document.addEventListener("visibilitychange", refreshQuietly);
    return () => {
      lifetime.abort();
      clearInterval(interval);
      document.removeEventListener("visibilitychange", refreshQuietly);
    };
  }, [agentsURL]);
  return { agents, isLoaded };
}
