import { expect, test } from "bun:test";
import { foldAgentActivity, summarizeToolInput } from "../foldAgentActivity";
import type { ReceivedAgentActivityEvent } from "../hooks/useAgentActivity";

/** An event as a test writes it: Claude Code, PID 1, unless it says otherwise. */
type TestEvent = Omit<ReceivedAgentActivityEvent, "harness" | "pid" | "sequence"> &
  Partial<Pick<ReceivedAgentActivityEvent, "pid">>;

let sequence = 0;
function received(event: TestEvent): ReceivedAgentActivityEvent {
  sequence += 1;
  return { harness: "claude-code", pid: 1, ...event, sequence };
}

/** The stream lists events newest first. */
function newestFirst(...events: ReceivedAgentActivityEvent[]): ReceivedAgentActivityEvent[] {
  return [...events].reverse();
}

test("a result joins the call it answers, so the call shows its output and status", () => {
  const call = received({
    eventType: "tool_call",
    timestamp: 1,
    toolName: "Bash",
    call: 1,
    toolInput: { command: "ls" },
  });
  const result = received({ eventType: "tool_result", timestamp: 2, call: 1, text: "a.txt", exitCode: 0 });
  const entries = foldAgentActivity(newestFirst(call, result), 0);
  expect(entries).toHaveLength(1);
  expect(entries[0]).toMatchObject({
    kind: "tool",
    toolName: "Bash",
    summary: "ls",
    hasCall: true,
    result: { text: "a.txt", isError: false, exitCode: 0 },
    timestamp: 1,
    agentKey: "claude-code:1",
  });
});

test("calls with the same number from different agents stay apart", () => {
  const first = received({ eventType: "tool_call", timestamp: 1, toolName: "Read", call: 1 });
  const other = received({ eventType: "tool_result", timestamp: 2, call: 1, pid: 2, text: "other agent" });
  const entries = foldAgentActivity(newestFirst(first, other), 0);
  expect(entries).toHaveLength(2);
  expect(entries[0]).toMatchObject({ kind: "tool", hasCall: false, toolName: "Tool", agentKey: "claude-code:2" });
  expect(entries[1]).toMatchObject({ kind: "tool", result: undefined });
});

test("messages are told apart by role and errors by flag", () => {
  const entries = foldAgentActivity(
    newestFirst(
      received({ eventType: "message", timestamp: 1, role: "user", text: "Fix it" }),
      received({ eventType: "message", timestamp: 2, role: "assistant", text: "Done" }),
      received({ eventType: "thinking", timestamp: 3, text: "Considering" }),
      received({ eventType: "error", timestamp: 4 }),
      received({ eventType: "message", timestamp: 5, text: "denied", isError: true }),
    ),
    0,
  );
  expect(entries.map((entry) => entry.kind)).toEqual(["error", "error", "thinking", "reply", "prompt"]);
  expect(entries[1]).toMatchObject({ text: "Error" });
});

test("named lifecycle events stay and unnamed ones without text are left out", () => {
  const entries = foldAgentActivity(
    newestFirst(
      received({ eventType: "run_started", timestamp: 1 }),
      received({ eventType: "title_change", timestamp: 2 }),
      received({ eventType: "compaction", timestamp: 3, text: "Context compacted" }),
      received({ eventType: "turn_aborted", timestamp: 4 }),
    ),
    0,
  );
  expect(entries.map((entry) => Reflect.get(entry, "label"))).toEqual([
    "Turn interrupted",
    "Compaction",
    "Session started",
  ]);
});

test("a session that started before the page opened says so once, with its current start time", () => {
  const earlier = received({ eventType: "run_started", timestamp: 50 });
  const before = received({ eventType: "run_started", timestamp: 100 });
  const other = received({ eventType: "run_started", timestamp: 60, pid: 2 });
  const after = received({ eventType: "run_started", timestamp: 300 });
  const entries = foldAgentActivity(newestFirst(earlier, other, before, after), 200);
  expect(entries.map((entry) => [entry.agentKey, Reflect.get(entry, "label"), entry.timestamp])).toEqual([
    ["claude-code:1", "Session started", 300],
    ["claude-code:1", "Already running when this page opened", 100],
    ["claude-code:2", "Already running when this page opened", 60],
  ]);
});

test("a call whose turn ended without its result is marked abandoned, and only that agent's", () => {
  const ended = received({ eventType: "tool_call", timestamp: 1, toolName: "Bash", call: 1 });
  const other = received({ eventType: "tool_call", timestamp: 2, toolName: "Bash", call: 1, pid: 2 });
  const answered = received({ eventType: "tool_call", timestamp: 3, toolName: "Read", call: 2 });
  const answer = received({ eventType: "tool_result", timestamp: 4, call: 2, text: "ok" });
  const turnEnd = received({ eventType: "turn_end", timestamp: 5 });
  const entries = foldAgentActivity(newestFirst(ended, other, answered, answer, turnEnd), 0);
  const tools = entries.filter((entry) => entry.kind === "tool");
  expect(tools.map((entry) => [entry.agentKey, entry.toolName, entry.isAbandoned])).toEqual([
    ["claude-code:1", "Read", false],
    ["claude-code:2", "Bash", false],
    ["claude-code:1", "Bash", true],
  ]);
  expect(tools.map((entry) => entry.isTracked)).toEqual([true, true, true]);
});

test("a response that stops to call a tool neither ends the turn nor shows; the next prompt does end it", () => {
  const running = received({ eventType: "tool_call", timestamp: 1, toolName: "Bash", call: 1 });
  const toolUseStop = received({ eventType: "turn_end", timestamp: 2, stopReason: "tool_use" });
  const stillRunning = foldAgentActivity(newestFirst(running, toolUseStop), 0);
  expect(stillRunning).toHaveLength(1);
  expect(stillRunning[0]).toMatchObject({ kind: "tool", isAbandoned: false });

  const prompt = received({ eventType: "message", timestamp: 3, role: "user", text: "Next" });
  const answered = foldAgentActivity(newestFirst(running, toolUseStop, prompt), 0);
  expect(answered.map((entry) => entry.kind)).toEqual(["prompt", "tool"]);
  expect(answered[1]).toMatchObject({ isAbandoned: true });

  const finished = received({ eventType: "turn_end", timestamp: 4, stopReason: "end_turn" });
  expect(foldAgentActivity(newestFirst(running, finished), 0)[1]).toMatchObject({ isAbandoned: true });
});

test("an exit code at the start of a failed result moves into the status", () => {
  const call = received({ eventType: "tool_call", timestamp: 1, toolName: "Bash", call: 1 });
  const result = received({
    eventType: "tool_result",
    timestamp: 2,
    call: 1,
    isError: true,
    text: "Exit code 3\nboom",
  });
  expect(foldAgentActivity(newestFirst(call, result), 0)[0]).toMatchObject({
    result: { text: "boom", exitCode: 3, isError: true },
  });
  const reported = received({ eventType: "tool_result", timestamp: 3, exitCode: 1, text: "Exit code 3\nkept" });
  expect(foldAgentActivity([reported], 0)[0]).toMatchObject({ result: { text: "Exit code 3\nkept", exitCode: 1 } });
});

test("long paths inside a command keep their start and their file", () => {
  expect(summarizeToolInput({ command: "bash /tmp/claude-1000/project/session/scratchpad/shots.sh v5" })).toBe(
    "bash /tmp/claude-1000/…/scratchpad/shots.sh v5",
  );
  expect(summarizeToolInput({ command: "cat ./a/b/c.ts" })).toBe("cat ./a/b/c.ts");
  expect(summarizeToolInput({ command: "ls /aaaaaaaaaaaaaaaaaaaa/bbbbbbbbbbbbbbbbbbbbbbbbb" })).toBe(
    "ls /aaaaaaaaaaaaaaaaaaaa/bbbbbbbbbbbbbbbbbbbbbbbbb",
  );
});

test("a shell command's summary starts at its first step that does something", () => {
  expect(summarizeToolInput({ command: "S=/tmp/x; bash $S/run.sh shot" })).toBe("bash $S/run.sh shot");
  expect(summarizeToolInput({ command: "cd /repo && A=1 && just test | tail" })).toBe("just test | tail");
  expect(summarizeToolInput({ command: "git log | head" })).toBe("git log | head");
  expect(summarizeToolInput({ command: "cd /repo" })).toBe("cd /repo");
  expect(summarizeToolInput({ command: "cd /repo &&" })).toBe("cd /repo &&");
});

test("a path summary is marked so its file name stays visible", () => {
  const read = received({
    eventType: "tool_call",
    timestamp: 1,
    toolName: "Read",
    toolInput: { file_path: "/a/b.ts" },
  });
  const bash = received({ eventType: "tool_call", timestamp: 2, toolName: "Bash", toolInput: { command: "ls" } });
  const entries = foldAgentActivity(newestFirst(read, bash), 0);
  expect(entries.map((entry) => entry.kind === "tool" && entry.isPathSummary)).toEqual([false, true]);
  expect(entries.map((entry) => entry.kind === "tool" && entry.isTracked)).toEqual([false, false]);
});

test("the summary is the argument a reader recognizes the call by, on one line", () => {
  expect(summarizeToolInput({ description: "List", command: "ls\n  -la" })).toBe("ls -la");
  expect(summarizeToolInput({ file_path: "/a.ts", limit: "10" })).toBe("/a.ts");
  expect(summarizeToolInput({ anything: "value" })).toBe("value");
  expect(summarizeToolInput({})).toBe("");
});
