import { expect, test } from "bun:test";
import type { ReceivedAgentActivityEvent } from "../hooks/useAgentActivity";
import { projectActivityThread } from "../projectActivityThread";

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

const AGENT = "claude-code:1";

test("a prompt and everything the agent does until the next one read as one exchange", () => {
  const messages = projectActivityThread(
    newestFirst(
      received({ eventType: "message", timestamp: 1, role: "user", text: "Fix it" }),
      received({ eventType: "thinking", timestamp: 2, text: "Looking first" }),
      received({ eventType: "thinking", timestamp: 3, text: "  " }),
      received({ eventType: "turn_end", timestamp: 4, role: "assistant", text: "On it." }),
      received({ eventType: "tool_call", timestamp: 5, toolName: "Bash", call: 1, toolInput: { command: "ls" } }),
      received({ eventType: "turn_end", timestamp: 6 }),
      received({ eventType: "tool_result", timestamp: 7, call: 1, text: "a.txt" }),
      received({ eventType: "message", timestamp: 8, role: "user", text: "Thanks" }),
    ),
    AGENT,
    false,
  );
  expect(messages.map((message) => message.role)).toEqual(["user", "assistant", "user"]);
  expect(messages[1]?.content).toEqual([
    { type: "reasoning", text: "Looking first" },
    { type: "text", text: "On it." },
    {
      type: "tool-call",
      toolCallId: "claude-code:1:1",
      toolName: "Bash",
      args: { command: "ls" },
      argsText: JSON.stringify({ command: "ls" }, null, 2),
      result: "a.txt",
      isError: false,
    },
  ]);
  expect(messages[1]?.status).toEqual({ type: "complete", reason: "stop" });
  expect(messages[0]?.createdAt).toEqual(new Date(1));
});

test("only the chosen agent's events count, and its last message runs while it works", () => {
  const messages = projectActivityThread(
    newestFirst(
      received({ eventType: "message", timestamp: 1, role: "user", text: "Mine" }),
      received({ eventType: "message", timestamp: 2, role: "user", text: "Theirs", pid: 2 }),
      received({ eventType: "tool_call", timestamp: 3, toolName: "Read", call: 4 }),
    ),
    AGENT,
    true,
  );
  expect(messages.map((message) => message.role)).toEqual(["user", "assistant"]);
  expect(messages[1]?.status).toEqual({ type: "running" });
  expect(messages[1]?.content[0]).toMatchObject({ type: "tool-call", toolName: "Read", args: {} });
});

test("a failed result marks its call, and a result without a call this page saw shows on its own", () => {
  const messages = projectActivityThread(
    newestFirst(
      received({ eventType: "tool_call", timestamp: 1, toolName: "Bash", call: 1 }),
      received({ eventType: "tool_result", timestamp: 2, call: 1, text: "boom", exitCode: 2 }),
      received({ eventType: "tool_result", timestamp: 3, call: 9, toolName: "Edit", text: "done" }),
      received({ eventType: "tool_result", timestamp: 4, text: "untracked", isError: true }),
    ),
    AGENT,
    false,
  );
  expect(messages).toHaveLength(1);
  expect(messages[0]?.content).toMatchObject([
    { toolName: "Bash", result: "boom", isError: true },
    { toolName: "Edit", result: "done", isError: false },
    { toolName: "an earlier call", result: "untracked", isError: true },
  ]);
});

test("an agent error ends its message and shows as an error", () => {
  const messages = projectActivityThread(
    newestFirst(
      received({ eventType: "turn_end", timestamp: 1, role: "assistant", text: "Trying" }),
      received({ eventType: "error", timestamp: 2, text: "Rate limited" }),
      received({ eventType: "error", timestamp: 3 }),
      received({ eventType: "turn_end", timestamp: 4, role: "assistant", text: "Back" }),
      received({ eventType: "run_started", timestamp: 5 }),
    ),
    AGENT,
    false,
  );
  expect(messages.map((message) => message.status)).toEqual([
    { type: "complete", reason: "stop" },
    { type: "incomplete", reason: "error", error: "Rate limited" },
    { type: "incomplete", reason: "error", error: "The agent reported an error." },
    { type: "complete", reason: "stop" },
  ]);
  expect(messages[2]?.content).toEqual([]);
});
