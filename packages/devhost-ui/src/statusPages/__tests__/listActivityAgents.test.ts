import { expect, test } from "bun:test";
import type { RunningAgent } from "../../devtools/shared/readRunningAgents";
import type { ReceivedAgentActivityEvent } from "../hooks/useAgentActivity";
import { describeUnlistedAgent, listActivityAgents, readHarnessName } from "../listActivityAgents";

function event(harness: string, pid: number, sequence: number): ReceivedAgentActivityEvent {
  return { harness, pid, sequence, eventType: "message", timestamp: sequence };
}

/** A running agent as a test writes it: working at the checkout root unless it says otherwise. */
type TestAgent = Partial<RunningAgent> & Pick<RunningAgent, "harness" | "key">;
type RunningAgentEntry = readonly [string, RunningAgent];

function running(agent: TestAgent): RunningAgentEntry {
  return [agent.key, { state: "working", subdirectory: ".", lastActivity: 1, isOwned: false, ...agent }];
}

test("lists agents by first event, then quiet ones, with names from the running list", () => {
  const agents = listActivityAgents(
    [event("codex", 2, 3), event("claude-code", 1, 2), event("codex", 2, 1)],
    new Map([
      running({ key: "claude-code:1", harness: "claude-code", name: "web: fix heading", state: "waiting" }),
      running({ key: "codex:2", harness: "codex", name: "web: relay latency", subdirectory: "apps/api" }),
      running({ key: "pi:3", harness: "pi", name: "web: docs" }),
    ]),
  );
  expect(agents.map((agent) => [agent.key, agent.shortLabel, agent.eventCount, agent.state])).toEqual([
    ["codex:2", "relay latency", 2, "working"],
    ["claude-code:1", "fix heading", 1, "waiting"],
    ["pi:3", "docs", 0, "working"],
  ]);
  expect(agents[0]?.detail).toBe("web: relay latency · Codex · PID 2 · apps/api");
});

test("an agent keeps its color whatever order agents appear in", () => {
  const first = listActivityAgents([event("codex", 2, 1), event("pi", 3, 2)], new Map());
  const second = listActivityAgents([event("pi", 3, 1), event("codex", 2, 2)], new Map());
  expect(first.find((agent) => agent.key === "codex:2")?.toneClassName).toBe(
    second.find((agent) => agent.key === "codex:2")?.toneClassName,
  );
  expect(first.find((agent) => agent.key === "pi:3")?.toneClassName).toBe(
    second.find((agent) => agent.key === "pi:3")?.toneClassName,
  );
});

test("agents that share a name are told apart by the end of their PID", () => {
  const long = listActivityAgents([event("codex", 2441832, 1), event("codex", 2317167, 2)], new Map());
  expect(long.map((agent) => [agent.suffix, agent.detail])).toEqual([
    ["#1832", "Codex · PID 2441832"],
    ["#7167", "Codex · PID 2317167"],
  ]);
  const agents = listActivityAgents([event("codex", 7, 1), event("codex", 9, 2)], new Map());
  expect(agents.map((agent) => [agent.label, agent.suffix])).toEqual([
    ["Codex", "#7"],
    ["Codex", "#9"],
  ]);
});

test("sessions of one harness are told apart by PID, whatever their names", () => {
  const agents = listActivityAgents(
    [event("codex", 7, 1), event("codex", 9, 2), event("pi", 4, 3)],
    new Map([
      running({ key: "codex:7", harness: "codex", name: "app: refactor the session store" }),
      running({ key: "codex:9", harness: "codex", name: "app: refactor the session timeout" }),
      running({ key: "pi:4", harness: "pi", name: "app: docs" }),
    ]),
  );
  expect(agents.map((agent) => agent.suffix)).toEqual(["#7", "#9", undefined]);
  // The names differ only past what the agent column shows.
  expect(agents[0]?.shortLabel).not.toBe(agents[1]?.shortLabel);
});

test("an agent the running list never named is described by its harness", () => {
  expect(readHarnessName("opencode")).toBe("OpenCode");
  expect(readHarnessName("future-harness")).toBe("future-harness");
  expect(describeUnlistedAgent("claude-code", 4)).toEqual({
    label: "Claude Code",
    shortLabel: "Claude Code",
    detail: "Claude Code · PID 4",
    toneClassName: "bg-muted-foreground",
  });
});
