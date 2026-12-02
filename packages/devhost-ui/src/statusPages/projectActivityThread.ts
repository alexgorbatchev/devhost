import type { ThreadMessageLike } from "@assistant-ui/react";
import type { ReceivedAgentActivityEvent } from "./hooks/useAgentActivity";

type ThreadPart = Exclude<ThreadMessageLike["content"], string>[number];
type ToolCallPart = Extract<ThreadPart, { type: "tool-call" }>;

interface IThreadDraft {
  id: string;
  role: "assistant" | "user";
  content: ThreadPart[];
  createdAt: Date;
  /** An agent error ends its message: the next part starts a new one. */
  error?: string;
}

/** Where a call sits, so its result can replace it with an answered copy. */
interface IPlacedToolCall {
  draft: IThreadDraft;
  index: number;
}

const THINKING_TYPES: ReadonlySet<string> = new Set(["thinking", "reasoning"]);

function isFailedResult(event: ReceivedAgentActivityEvent): boolean {
  return event.isError === true || (event.exitCode !== undefined && event.exitCode !== 0);
}

function readToolCall(event: ReceivedAgentActivityEvent): ToolCallPart {
  const input = event.toolInput ?? {};
  return {
    type: "tool-call",
    toolCallId: `${event.harness}:${event.pid}:${event.call ?? `event-${event.sequence}`}`,
    // A result whose call came before the page opened carries no name of its own.
    toolName: event.toolName ?? "an earlier call",
    args: input,
    argsText: JSON.stringify(input, null, 2),
  };
}

/** The part an event adds to an assistant message, or nothing for an event that says nothing to a reader. */
function readAssistantPart(event: ReceivedAgentActivityEvent): ThreadPart | undefined {
  const text = event.text ?? "";
  if (event.eventType === "tool_call") return readToolCall(event);
  if (event.eventType === "tool_result")
    return { ...readToolCall(event), result: text, isError: isFailedResult(event) };
  if (THINKING_TYPES.has(event.eventType)) return text.trim() === "" ? undefined : { type: "reasoning", text };
  if (event.role === "assistant" && text !== "") return { type: "text", text };
  return undefined;
}

/**
 * One agent's activity as the conversation the Thread renders: each prompt a user message, and everything the agent
 * does until the next prompt (replies, reasoning, tool calls with their results) one assistant message. Events arrive
 * newest first, from every agent; `isRunning` marks the agent's last message as still going.
 */
export function projectActivityThread(
  events: readonly ReceivedAgentActivityEvent[],
  agentKey: string,
  isRunning: boolean,
): ThreadMessageLike[] {
  const drafts: IThreadDraft[] = [];
  const calls = new Map<string, IPlacedToolCall>();
  const own = events.filter((event) => `${event.harness}:${event.pid}` === agentKey).reverse();
  for (const event of own) {
    const text = event.text ?? "";
    const isTool = event.eventType.startsWith("tool_");
    if (!isTool && event.role === "user" && text !== "") {
      drafts.push({
        id: `${agentKey}:${event.sequence}`,
        role: "user",
        content: [{ type: "text", text }],
        createdAt: new Date(event.timestamp),
      });
      continue;
    }
    if (!isTool && (event.eventType === "error" || event.isError === true)) {
      drafts.push({
        id: `${agentKey}:${event.sequence}`,
        role: "assistant",
        content: text === "" ? [] : [{ type: "text", text }],
        createdAt: new Date(event.timestamp),
        error: text || "The agent reported an error.",
      });
      continue;
    }
    const part = readAssistantPart(event);
    if (part === undefined) continue;
    const callId = part.type === "tool-call" ? (part.toolCallId ?? "") : "";
    // A result fills in the call it answers, so the call shows its output in place.
    const call = event.eventType === "tool_result" ? calls.get(callId) : undefined;
    if (call !== undefined && part.type === "tool-call") {
      const answered = call.draft.content[call.index];
      if (answered?.type === "tool-call")
        call.draft.content[call.index] = { ...answered, result: part.result, isError: part.isError };
      continue;
    }
    let last = drafts.at(-1);
    if (last?.role !== "assistant" || last.error !== undefined) {
      last = {
        id: `${agentKey}:${event.sequence}`,
        role: "assistant",
        content: [],
        createdAt: new Date(event.timestamp),
      };
      drafts.push(last);
    }
    if (part.type === "tool-call") calls.set(callId, { draft: last, index: last.content.length });
    last.content.push(part);
  }
  return drafts.map((draft, index): ThreadMessageLike => {
    const isLast = index === drafts.length - 1;
    const base = { id: draft.id, role: draft.role, content: draft.content, createdAt: draft.createdAt };
    if (draft.role === "user") return base;
    if (draft.error !== undefined)
      return { ...base, status: { type: "incomplete", reason: "error", error: draft.error } };
    return { ...base, status: isLast && isRunning ? { type: "running" } : { type: "complete", reason: "stop" } };
  });
}
