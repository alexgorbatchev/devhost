type RestoreStorage = () => void;

export function resetJotaiDevtoolsStorage(): RestoreStorage {
  const saved = Object.entries(localStorage).filter(([key]) => key.startsWith("jotai-devtools-"));
  for (const [key] of saved) localStorage.removeItem(key);

  return () => {
    for (const key of Object.keys(localStorage).filter((key) => key.startsWith("jotai-devtools-")))
      localStorage.removeItem(key);
    for (const [key, value] of saved) localStorage.setItem(key, value);
  };
}

/**
 * Clears what the native shells persist and gives each shell its own broadcast channel. An unmounted shell never closes
 * its channel, so on a shared one a shell from an earlier story or mount echoes every open and close to the current
 * one, late enough to undo the next toggle.
 */
export function isolateTanStackDevtools(): RestoreStorage {
  const NativeBroadcastChannel = window.BroadcastChannel;
  window.BroadcastChannel = class extends NativeBroadcastChannel {
    constructor(name: string) {
      super(`${name}-${crypto.randomUUID()}`);
    }
  };
  const keys = ["tanstack_devtools_state", "tanstack_devtools_settings", "pip_open"];
  const saved = new Map(keys.map((key) => [key, localStorage.getItem(key)]));
  for (const key of keys) localStorage.removeItem(key);
  return () => {
    window.BroadcastChannel = NativeBroadcastChannel;
    for (const key of keys) localStorage.removeItem(key);
    for (const [key, value] of saved) {
      if (value !== null) localStorage.setItem(key, value);
    }
  };
}

export function readScriptRequestsSince(startTime: number): string[] {
  return performance
    .getEntriesByType("resource")
    .filter(
      (entry) =>
        entry instanceof PerformanceResourceTiming && entry.initiatorType === "script" && entry.startTime >= startTime,
    )
    .map((entry) => entry.name);
}
