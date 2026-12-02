import type { RunningAgent } from "../devtools/shared/readRunningAgents";
import type { ReceivedAgentActivityEvent } from "./hooks/useAgentActivity";
import { readSharedPrefix } from "./readSharedPrefix";

export interface IActivityAgentIdentity {
  label: string;
  /** The label without the part every agent's label shares, for the narrow agent column. */
  shortLabel: string;
  /** Tells apart agents that share a label, such as two unnamed sessions of one harness. */
  suffix?: string;
  /** Name, harness, PID, and subdirectory, for tooltips and accessible names. */
  detail: string;
  toneClassName: string;
}

export interface IActivityAgent extends IActivityAgentIdentity {
  /** `harness:pid`, the key the running agents list uses. */
  key: string;
  eventCount: number;
  state?: RunningAgent["state"];
}

interface IAgentEventCount {
  harness: string;
  count: number;
  first: number;
}

const HARNESS_NAMES: Readonly<Record<string, string>> = {
  "claude-code": "Claude Code",
  codex: "Codex",
  opencode: "OpenCode",
  pi: "Pi",
};

/** The end of a PID that tells sessions apart in the narrow agent column; the tooltip has the whole PID. */
const SHORT_PID_LENGTH = 4;

/** Distinct marker colors for agents. */
// Amber and red stay free for approval requests and failures; grey would read as inactive.
const AGENT_TONES = ["bg-primary", "bg-(--dh-ok)", "bg-(--dh-mark-alt)"] as const;

/** An agent's marker color, from its key alone, so it never changes while the page is open. */
function readAgentTone(key: string): string {
  let hash = 0;
  for (const character of key) hash = (hash * 31 + (character.codePointAt(0) ?? 0)) % 1_000_003;
  return AGENT_TONES[hash % AGENT_TONES.length] ?? "bg-muted-foreground";
}

export function readHarnessName(harness: string): string {
  return HARNESS_NAMES[harness] ?? harness;
}

/** An agent the running agents list has not named, from its events alone. */
export function describeUnlistedAgent(harness: string, pid: number): IActivityAgentIdentity {
  const name = readHarnessName(harness);
  return { label: name, shortLabel: name, detail: `${name} · PID ${pid}`, toneClassName: "bg-muted-foreground" };
}

/** Every agent the page knows: those with events, in order of first event, then those still quiet. */
export function listActivityAgents(
  events: readonly ReceivedAgentActivityEvent[],
  running: ReadonlyMap<string, RunningAgent>,
): IActivityAgent[] {
  const counts = new Map<string, IAgentEventCount>();
  for (const event of events) {
    const key = `${event.harness}:${event.pid}`;
    const current = counts.get(key);
    if (current === undefined) counts.set(key, { harness: event.harness, count: 1, first: event.sequence });
    else {
      current.count += 1;
      current.first = Math.min(current.first, event.sequence);
    }
  }
  const keys = [...counts.entries()].sort((left, right) => left[1].first - right[1].first).map(([key]) => key);
  for (const agent of running.values()) if (!counts.has(agent.key)) keys.push(agent.key);
  const harnesses = keys.map((key) => readHarnessName(running.get(key)?.harness ?? counts.get(key)?.harness ?? ""));
  const labels = keys.map((key, index) => running.get(key)?.name ?? harnesses[index] ?? key);
  const sharedPrefix = readSharedPrefix(labels);
  return keys.map((key, index) => {
    const known = running.get(key);
    const label = labels[index] ?? key;
    const pid = key.slice(key.lastIndexOf(":") + 1);
    const where = known && known.subdirectory !== "." ? ` · ${known.subdirectory}` : "";
    // Sessions of one harness can have names that look alike once cut short, so each shows its PID, in the rows and
    // the filter alike.
    const harness = harnesses[index];
    const isAmbiguous = harnesses.indexOf(harness) !== harnesses.lastIndexOf(harness);
    return {
      key,
      label,
      shortLabel: label.slice(sharedPrefix.length),
      suffix: isAmbiguous ? `#${pid.slice(-SHORT_PID_LENGTH)}` : undefined,
      detail: [label, harness === label ? undefined : harness, `PID ${pid}${where}`].filter(Boolean).join(" · "),
      toneClassName: readAgentTone(key),
      eventCount: counts.get(key)?.count ?? 0,
      state: known?.state,
    };
  });
}
