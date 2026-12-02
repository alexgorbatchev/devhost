import type { ReceivedAgentActivityEvent } from "./hooks/useAgentActivity";

interface IActivityToolResult {
  text: string;
  isError: boolean;
  exitCode?: number;
}

interface IActivityEntryBase {
  /** Stable for the life of the page: the sequence of the event that created the entry. */
  key: number;
  /** `harness:pid`, the key the running agents list uses. */
  agentKey: string;
  harness: string;
  pid: number;
  timestamp: number;
}

export interface IActivityToolEntry extends IActivityEntryBase {
  kind: "tool";
  toolName: string;
  input: Readonly<Record<string, string>>;
  /** The argument that says most about the call, such as a command or a path. */
  summary: string;
  /** The summary is a path, whose end (the file name) matters more than its start. */
  isPathSummary: boolean;
  /** The harness numbered the call, so its result can be matched; untracked calls never show one. */
  isTracked: boolean;
  /** The turn that made the call ended without its result, so none will come. */
  isAbandoned: boolean;
  /** Absent until the result arrives; a call the harness gives no ID never gets one. */
  result?: IActivityToolResult;
  /** False for a result whose call this page did not see, such as one made before it opened. */
  hasCall: boolean;
}

export interface IActivityTextEntry extends IActivityEntryBase {
  kind: "error" | "prompt" | "reply" | "thinking";
  text: string;
}

export interface IActivityLifecycleEntry extends IActivityEntryBase {
  kind: "lifecycle";
  label: string;
  text: string;
}

export type ActivityEntry = IActivityLifecycleEntry | IActivityTextEntry | IActivityToolEntry;

const SUMMARY_KEYS = [
  "command",
  "cmd",
  "file_path",
  "filePath",
  "path",
  "pattern",
  "query",
  "url",
  "skill",
  "description",
  "prompt",
] as const;

const LIFECYCLE_LABELS: Readonly<Record<string, string>> = {
  run_started: "Session started",
  turn_start: "Turn started",
  turn_end: "Turn finished",
  turn_aborted: "Turn interrupted",
};

const ALREADY_RUNNING = "Already running when this page opened";

const THINKING_TYPES = new Set(["thinking", "reasoning"]);

const PATH_KEYS: ReadonlySet<string> = new Set(["file_path", "filePath", "path"]);

/** A leading step that only sets up a shell command, a variable assignment or a change of directory, and its separator. */
const LEADING_SETUP_STEP = /^(?:[A-Za-z_][A-Za-z0-9_]*=\S*|cd\s+\S+)\s*(?:&&|;)\s*/;

/**
 * A shell command from its first step that does something: agents often start with `cd` or variable assignments,
 * which push the action past what fits on one line.
 */
function skipSetupSteps(command: string): string {
  let rest = command;
  for (let step = LEADING_SETUP_STEP.exec(rest); step !== null; step = LEADING_SETUP_STEP.exec(rest)) {
    const next = rest.slice(step[0].length);
    if (next === "") break;
    rest = next;
  }
  return rest;
}

/** Path arguments longer than this keep only their first and last two segments in a command's summary. */
const LONG_PATH_LENGTH = 40;
const PATH_TOKEN = /(?:[\w.~$-]*\/)+[\w.$-]+/g;

/** Shortens long paths inside a command to `start/…/directory/file`, so the command and its target both fit. */
function shortenPaths(command: string): string {
  return command.replace(PATH_TOKEN, (path) => {
    if (path.length <= LONG_PATH_LENGTH) return path;
    const segments = path.split("/");
    // An absolute path starts with an empty segment; keep two named ones either way.
    const head = segments[0] === "" ? 3 : 2;
    if (segments.length <= head + 3) return path;
    return [...segments.slice(0, head), "…", ...segments.slice(-2)].join("/");
  });
}

/** The argument a reader recognizes a call by, on one line. */
export function summarizeToolInput(input: Readonly<Record<string, string>>): string {
  const key = SUMMARY_KEYS.find((candidate) => input[candidate]);
  const value = key === undefined ? Object.values(input)[0] : input[key];
  const line = (value ?? "").replace(/\s+/g, " ").trim();
  return key === "command" || key === "cmd" ? shortenPaths(skipSetupSteps(line)) : line;
}

/** Claude Code starts a failed command's output with this line instead of reporting the exit code separately. */
const EXIT_CODE_LINE = /^Exit code (\d+)\n?/;

/** The result, with an exit code its text reports moved into `exitCode`. */
function readToolResult(event: ReceivedAgentActivityEvent): IActivityToolResult {
  const text = event.text ?? "";
  const reported = event.exitCode === undefined ? EXIT_CODE_LINE.exec(text) : null;
  if (reported === null) return { text, isError: event.isError === true, exitCode: event.exitCode };
  return { text: text.slice(reported[0].length), isError: event.isError === true, exitCode: Number(reported[1]) };
}

function isPathInput(input: Readonly<Record<string, string>>): boolean {
  const key = SUMMARY_KEYS.find((candidate) => input[candidate]);
  return key !== undefined && PATH_KEYS.has(key);
}

function readEventType(eventType: string): string {
  const words = eventType.replaceAll("_", " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function createBase(event: ReceivedAgentActivityEvent): IActivityEntryBase {
  return {
    key: event.sequence,
    agentKey: `${event.harness}:${event.pid}`,
    harness: event.harness,
    pid: event.pid,
    timestamp: event.timestamp,
  };
}

function createEntry(event: ReceivedAgentActivityEvent, openedAt: number): ActivityEntry {
  const base = createBase(event);
  const text = event.text ?? "";
  if (event.eventType === "tool_call" || event.eventType === "tool_result") {
    const input = event.toolInput ?? {};
    return {
      ...base,
      kind: "tool",
      toolName: event.toolName ?? "Tool",
      input,
      summary: summarizeToolInput(input),
      isPathSummary: isPathInput(input),
      isTracked: event.call !== undefined,
      isAbandoned: false,
      hasCall: event.eventType === "tool_call",
      result: event.eventType === "tool_result" ? readToolResult(event) : undefined,
    };
  }
  if (event.isError === true || event.eventType === "error")
    return { ...base, kind: "error", text: text || readEventType(event.eventType) };
  if (THINKING_TYPES.has(event.eventType) && text) return { ...base, kind: "thinking", text };
  if (text && event.role === "user") return { ...base, kind: "prompt", text };
  if (text && event.role === "assistant") return { ...base, kind: "reply", text };
  return {
    ...base,
    kind: "lifecycle",
    label:
      // A session that started before the page opened is reported once the stream does, with its own start time.
      event.eventType === "run_started" && event.timestamp < openedAt
        ? ALREADY_RUNNING
        : (LIFECYCLE_LABELS[event.eventType] ?? readEventType(event.eventType)),
    text,
  };
}

/** A model response that stopped to call a tool: the turn goes on, so it is neither a boundary nor news. */
function isToolUseStop(event: ReceivedAgentActivityEvent): boolean {
  return event.eventType === "turn_end" && event.stopReason === "tool_use";
}

/**
 * Whether the agent's turn is over, so its unanswered calls get no result: an interrupt, a new session, a finished
 * response that did not stop for a tool, or the user's next prompt.
 */
function endsTurn(event: ReceivedAgentActivityEvent): boolean {
  if (event.eventType === "turn_end") return !isToolUseStop(event);
  if (event.eventType === "turn_aborted" || event.eventType === "run_started") return true;
  return event.role === "user" && Boolean(event.text) && !event.eventType.startsWith("tool_");
}

function isUnnamedLifecycle(event: ReceivedAgentActivityEvent): boolean {
  if (event.text || event.isError === true || event.toolName !== undefined) return false;
  if (event.eventType.startsWith("tool_") || event.eventType === "error") return false;
  return isToolUseStop(event) || LIFECYCLE_LABELS[event.eventType] === undefined;
}

/**
 * Turns the stream into what the page lists, newest first: each tool result joins the call it answers, so a call
 * and its output read as one entry. Events arrive newest first.
 */
export function foldAgentActivity(
  events: readonly ReceivedAgentActivityEvent[],
  /** When the page opened: session starts reported from before it are labeled so. */
  openedAt: number,
): ActivityEntry[] {
  const entries: ActivityEntry[] = [];
  const calls = new Map<string, IActivityToolEntry>();
  /** Each agent's calls still waiting for a result. */
  const open = new Map<string, Set<IActivityToolEntry>>();
  for (const event of [...events].reverse()) {
    const agentKey = `${event.harness}:${event.pid}`;
    if (endsTurn(event)) {
      // A result never comes once the turn that made the call is over.
      for (const pending of open.get(agentKey) ?? []) pending.isAbandoned = true;
      open.delete(agentKey);
    }
    // A lifecycle event this page has no name for, such as a title change, says nothing without text.
    if (isUnnamedLifecycle(event)) continue;
    const callKey = event.call === undefined ? undefined : `${agentKey}:${event.call}`;
    const call = callKey === undefined ? undefined : calls.get(callKey);
    if (event.eventType === "tool_result" && call !== undefined) {
      call.result = readToolResult(event);
      call.isAbandoned = false;
      open.get(agentKey)?.delete(call);
      continue;
    }
    const entry = createEntry(event, openedAt);
    if (entry.kind === "tool" && event.eventType === "tool_call" && callKey !== undefined) {
      calls.set(callKey, entry);
      const pending = open.get(agentKey) ?? new Set();
      pending.add(entry);
      open.set(agentKey, pending);
    }
    entries.push(entry);
  }
  // A process can report several earlier sessions when the stream opens; only the one it runs now matters.
  const currentStarts = new Map<string, number>();
  for (const entry of entries)
    if (entry.kind === "lifecycle" && entry.label === ALREADY_RUNNING) currentStarts.set(entry.agentKey, entry.key);
  return entries
    .filter(
      (entry) =>
        entry.kind !== "lifecycle" ||
        entry.label !== ALREADY_RUNNING ||
        currentStarts.get(entry.agentKey) === entry.key,
    )
    .reverse();
}
