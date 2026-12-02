/** Arguments a reader recognizes a tool call by, most telling first. */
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

/**
 * Summaries longer than this end in an ellipsis, so a tool's label stays on one line; opening the call shows every
 * argument whole.
 */
const SUMMARY_LENGTH = 64;

/** Path arguments longer than this keep only their first and last two segments in a command's summary. */
const LONG_PATH_LENGTH = 40;
const PATH_TOKEN = /(?:[\w.~$-]*\/)+[\w.$-]+/g;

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

/** The argument a reader recognizes a call by, on one line, as Claude Code shows it beside the tool's name. */
export function summarizeToolInput(input: Readonly<Record<string, unknown>>): string {
  const key = SUMMARY_KEYS.find((candidate) => typeof input[candidate] === "string" && input[candidate] !== "");
  const value = key === undefined ? Object.values(input).find((entry) => typeof entry === "string") : input[key];
  const line = (typeof value === "string" ? value : "").replace(/\s+/g, " ").trim();
  const summary = key === "command" || key === "cmd" ? skipSetupSteps(line) : line;
  const shortened = shortenPaths(summary);
  return shortened.length > SUMMARY_LENGTH ? `${shortened.slice(0, SUMMARY_LENGTH - 1)}…` : shortened;
}
