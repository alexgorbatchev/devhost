import { Spinner } from "@alexgorbatchev/shadcn";
import {
  BotIcon,
  BrainIcon,
  CircleAlertIcon,
  CircleDotIcon,
  MessageSquareTextIcon,
  WrenchIcon,
  type LucideIcon,
} from "lucide-react";
import type { ReactElement } from "react";
import type { ActivityEntry, IActivityTextEntry, IActivityToolEntry } from "../foldAgentActivity";
import type { IActivityAgentIdentity } from "../listActivityAgents";

/** Lines of failed output shown before the rest folds away: enough to see what went wrong. */
const ERROR_PREVIEW_LINES = 3;

interface IAgentActivityEntryProps {
  entry: ActivityEntry;
  agent: IActivityAgentIdentity;
  isAgentShown: boolean;
  /** Shows only this entry's agent. */
  onSelectAgent: VoidFunction;
}

interface ITextProps {
  text: string;
}

interface IMessageTextProps {
  text: string;
  isPrompt: boolean;
}

interface IToolEntryProps {
  entry: IActivityToolEntry;
}

interface IEntryBodyProps {
  entry: IActivityTextEntry | IActivityToolEntry;
}

interface IAgentCellProps {
  agent: IActivityAgentIdentity;
  onSelect: VoidFunction;
}

interface IEntryHeadingProps {
  icon: LucideIcon;
  title: string;
  titleClassName: string;
}

const timeFormat = new Intl.DateTimeFormat(undefined, {
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

const KIND_LABELS = {
  error: "Error",
  prompt: "Prompt",
  reply: "Reply",
  thinking: "Thinking",
} as const;

const KIND_ICONS: Readonly<Record<keyof typeof KIND_LABELS, LucideIcon>> = {
  error: CircleAlertIcon,
  prompt: MessageSquareTextIcon,
  reply: BotIcon,
  thinking: BrainIcon,
};

/**
 * Every disclosure in the feed looks and behaves alike: readable text, a 24px target, a visible focus ring, and a
 * chevron that turns when it opens. Its `<details>` carries the `group` class.
 */
const DISCLOSURE_CLASS_NAME =
  "flex min-h-6 w-fit cursor-pointer list-none items-center gap-1.5 rounded-sm pr-1 text-xs text-foreground/80 select-none before:inline-block before:w-3 before:text-center before:transition-transform before:content-['▸'] hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring group-open:before:rotate-90";
const OUTPUT_CLASS_NAME =
  "m-0 max-h-96 overflow-auto whitespace-pre-wrap rounded-sm bg-muted px-3 py-2 text-[13px] leading-5";
const ERROR_OUTPUT_CLASS_NAME =
  "m-0 max-h-96 overflow-auto whitespace-pre-wrap rounded-sm border-l-2 border-destructive bg-destructive/10 px-3 py-2 text-[13px] leading-5";
/**
 * A failure's last lines, where the diagnostic usually is. Its height is capped so wrapped lines cannot fill a phone,
 * and its content sits at the bottom, so what the cap cuts is the start, never the error at the end.
 */
const ERROR_PREVIEW_CLASS_NAME =
  "m-0 flex max-h-32 flex-col justify-end overflow-hidden whitespace-pre-wrap rounded-sm border-l-2 border-destructive bg-destructive/10 px-3 py-2 text-[13px] leading-5 group-open:hidden";

function splitLines(text: string): string[] {
  return text.replace(/\n+$/, "").split("\n");
}

function countLines(lines: readonly string[]): string {
  return `${lines.length} ${lines.length === 1 ? "line" : "lines"}`;
}

/** The end of a failure's output, where the error usually is, and how many lines come before it. */
function readErrorTail(lines: readonly string[]): string {
  const tail = lines.slice(-ERROR_PREVIEW_LINES).join("\n");
  const omitted = lines.length - ERROR_PREVIEW_LINES;
  return omitted > 0 ? `… ${omitted} earlier ${omitted === 1 ? "line" : "lines"}\n${tail}` : tail;
}

/** Whether a tool result reports failure, by its error flag or a nonzero exit code. */
function hasToolFailed(entry: IActivityToolEntry): boolean {
  const result = entry.result;
  return result !== undefined && (result.isError || (result.exitCode !== undefined && result.exitCode !== 0));
}

/** An error message, with its end shown at once and the whole of it a click away. */
function ErrorBlock({ text }: ITextProps): ReactElement {
  const lines = splitLines(text);
  if (lines.length <= ERROR_PREVIEW_LINES)
    return (
      <pre className={ERROR_OUTPUT_CLASS_NAME} data-testid="ErrorBlock">
        {lines.join("\n")}
      </pre>
    );
  return (
    <details className="group" data-testid="ErrorBlock">
      <summary className="flex cursor-pointer list-none flex-col gap-1 rounded-sm focus-visible:outline-2 focus-visible:outline-ring">
        <pre className={ERROR_PREVIEW_CLASS_NAME}>
          <span>{readErrorTail(lines)}</span>
        </pre>
        <span className={DISCLOSURE_CLASS_NAME}>
          <span className="group-open:hidden">Show all {countLines(lines)}</span>
          <span className="hidden group-open:inline">Show less</span>
        </span>
      </summary>
      <pre className={ERROR_OUTPUT_CLASS_NAME}>{lines.join("\n")}</pre>
    </details>
  );
}

/** Status sits in one column on wide screens, so a reader scans every call's result at the same place. */
const STATUS_CLASS_NAME =
  "ml-auto flex shrink-0 items-center justify-end gap-1.5 text-xs text-muted-foreground sm:ml-0 sm:w-40";
const FAILED_STATUS_CLASS_NAME =
  "ml-auto flex shrink-0 items-center justify-end text-xs font-semibold text-destructive sm:ml-0 sm:w-40 before:mr-1.5 before:content-['✕']";

/** Messages longer than this many lines, or characters, show a preview first. */
const MESSAGE_PREVIEW_LINES = 4;
const MESSAGE_PREVIEW_LENGTH = 400;

/** A prompt or reply: short ones in full, long ones as a few lines that open to the rest. */
function MessageText({ text, isPrompt }: IMessageTextProps): ReactElement {
  const textClassName = isPrompt
    ? "m-0 border-l-2 border-primary pl-3 text-sm leading-6 whitespace-pre-wrap"
    : "m-0 text-sm leading-6 whitespace-pre-wrap";
  const isLong = text.split("\n").length > MESSAGE_PREVIEW_LINES || text.length > MESSAGE_PREVIEW_LENGTH;
  if (!isLong)
    return (
      <p className={textClassName} data-testid="MessageText">
        {text}
      </p>
    );
  return (
    <details className="group" data-testid="MessageText">
      <summary className="flex cursor-pointer list-none flex-col gap-1 rounded-sm focus-visible:outline-2 focus-visible:outline-ring">
        <span className={`${textClassName} line-clamp-4 group-open:line-clamp-none`}>{text}</span>
        <span className={DISCLOSURE_CLASS_NAME}>
          <span className="group-open:hidden">Show the whole message</span>
          <span className="hidden group-open:inline">Show less</span>
        </span>
      </summary>
    </details>
  );
}

function ToolStatus({ entry }: IToolEntryProps): ReactElement {
  const result = entry.result;
  if (result === undefined)
    return entry.isTracked && !entry.isAbandoned ? (
      <span className={STATUS_CLASS_NAME} data-testid="ToolStatus">
        <Spinner />
        awaiting result
      </span>
    ) : (
      <span className={STATUS_CLASS_NAME} data-testid="ToolStatus">
        result not reported
      </span>
    );
  if (hasToolFailed(entry))
    return (
      <span className={FAILED_STATUS_CLASS_NAME} data-testid="ToolStatus">
        {result.exitCode === undefined ? "Failed" : `Failed · exit ${result.exitCode}`}
      </span>
    );
  return (
    <span className={STATUS_CLASS_NAME} data-testid="ToolStatus">
      {result.exitCode === undefined ? "done" : `exit ${result.exitCode}`}
    </span>
  );
}

/**
 * A tool call on one line: the tool, what it touched, its status, and how much output it produced. Opening it shows
 * every argument and the whole output. A failure also shows the end of its output without opening.
 */
function ToolCall({ entry }: IToolEntryProps): ReactElement {
  const names = Object.keys(entry.input);
  const output = entry.result?.text ? splitLines(entry.result.text) : [];
  const hasFailed = hasToolFailed(entry);
  const preview =
    entry.summary || (names.length === 0 ? "" : `${names.length} ${names.length === 1 ? "argument" : "arguments"}`);
  const hasDetails = names.length > 0 || output.length > 0;
  return (
    <details className="group min-w-0" data-testid="ToolCall">
      <summary
        className={
          hasDetails
            ? "flex cursor-pointer list-none flex-col gap-1.5 rounded-sm focus-visible:outline-2 focus-visible:outline-ring"
            : "pointer-events-none flex list-none flex-col gap-1.5"
        }
        data-testid="ToolCall--summary"
      >
        <span className="flex min-h-6 min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-sm leading-5 sm:flex-nowrap">
          <span
            className={
              hasDetails
                ? "flex shrink-0 items-center gap-1.5 font-semibold before:inline-block before:w-3 before:text-center before:text-xs before:text-muted-foreground before:transition-transform before:content-['▸'] group-open:before:rotate-90"
                : "flex shrink-0 items-center gap-1.5 font-semibold before:inline-block before:w-3"
            }
          >
            <WrenchIcon size={14} aria-hidden="true" />
            {entry.toolName}
          </span>
          {preview === "" ? (
            <span className="hidden flex-1 sm:block" />
          ) : (
            <code
              className={
                entry.isPathSummary
                  ? "order-last min-w-0 basis-full truncate rounded-sm bg-muted px-2 text-left text-[13px] [direction:rtl] sm:order-none sm:flex-1 sm:basis-auto"
                  : "order-last line-clamp-2 min-w-0 basis-full rounded-sm bg-muted px-2 text-[13px] sm:order-none sm:line-clamp-none sm:flex-1 sm:basis-auto sm:truncate"
              }
              title={entry.summary || undefined}
            >
              {/* A path keeps its end, the file name, when it does not fit. */}
              {entry.isPathSummary ? <bdi>{preview}</bdi> : preview}
            </code>
          )}
          <ToolStatus entry={entry} />
          <span className="shrink-0 text-right text-xs text-muted-foreground tabular-nums sm:w-16">
            {output.length === 0 ? "" : countLines(output)}
          </span>
        </span>
        {hasFailed && output.length > 0 ? (
          <>
            <pre className={ERROR_PREVIEW_CLASS_NAME}>
              <span>{readErrorTail(output)}</span>
            </pre>
            {/* The line count is in the status column; the link says what opening adds. */}
            {output.length > ERROR_PREVIEW_LINES || names.length > 0 ? (
              <span className={`${DISCLOSURE_CLASS_NAME} group-open:hidden`}>
                {output.length > ERROR_PREVIEW_LINES ? "Show full output" : "Show details"}
              </span>
            ) : null}
          </>
        ) : null}
        {entry.hasCall ? null : <span className="text-xs text-muted-foreground">Called before this page opened.</span>}
      </summary>
      <div className="mt-1.5 flex flex-col gap-1.5">
        {names.length === 0 ? null : (
          <dl className="m-0 grid grid-cols-[max-content_minmax(0,1fr)] gap-x-3 gap-y-1 rounded-sm bg-muted px-3 py-2 text-[13px] leading-5">
            {names.map((name) => (
              <div key={name} className="contents">
                <dt className="text-muted-foreground">{name}</dt>
                <dd className="m-0 whitespace-pre-wrap">{entry.input[name]}</dd>
              </div>
            ))}
          </dl>
        )}
        {output.length === 0 ? null : (
          <pre className={hasFailed ? ERROR_OUTPUT_CLASS_NAME : OUTPUT_CLASS_NAME}>{output.join("\n")}</pre>
        )}
      </div>
    </details>
  );
}

/**
 * The agent: its own column on wide screens, beside the time on narrow ones. Pressing it shows only that agent's
 * activity; its full name and PID are in its accessible name and tooltip.
 */
function AgentCell({ agent, onSelect }: IAgentCellProps): ReactElement {
  return (
    <button
      aria-label={`Show only ${agent.detail}`}
      className="flex min-h-6 min-w-0 cursor-pointer items-center gap-1.5 self-start rounded-sm text-left text-xs leading-5 text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
      data-testid="AgentCell"
      title={agent.detail}
      type="button"
      onClick={onSelect}
    >
      <span
        aria-hidden="true"
        className={`size-2 shrink-0 rounded-full ring-1 ring-foreground/25 ${agent.toneClassName}`}
      />
      <span className="truncate">{agent.shortLabel}</span>
      {agent.suffix === undefined ? null : <span className="shrink-0 tabular-nums">{agent.suffix}</span>}
    </button>
  );
}

function EntryHeading({ icon: Icon, title, titleClassName }: IEntryHeadingProps): ReactElement {
  return (
    <div className="flex min-h-6 min-w-0 flex-wrap items-center gap-x-2 text-sm leading-5" data-testid="EntryHeading">
      <span className={`flex shrink-0 items-center gap-1.5 font-semibold ${titleClassName}`}>
        <Icon size={14} aria-hidden="true" />
        {title}
      </span>
    </div>
  );
}

const TITLE_CLASS_NAMES: Readonly<Record<IActivityTextEntry["kind"], string>> = {
  error: "text-destructive",
  prompt: "text-primary",
  reply: "text-foreground",
  thinking: "text-muted-foreground",
};

function EntryBody({ entry }: IEntryBodyProps): ReactElement {
  if (entry.kind === "tool") return <ToolCall entry={entry} />;
  return (
    <div className="flex min-w-0 flex-col gap-1.5" data-testid="EntryBody">
      <EntryHeading
        icon={KIND_ICONS[entry.kind]}
        title={KIND_LABELS[entry.kind]}
        titleClassName={TITLE_CLASS_NAMES[entry.kind]}
      />
      {entry.kind === "prompt" ? (
        <MessageText isPrompt text={entry.text} />
      ) : entry.kind === "thinking" ? (
        <details className="group">
          <summary className={DISCLOSURE_CLASS_NAME}>
            <span className="group-open:hidden">Show reasoning</span>
            <span className="hidden group-open:inline">Hide reasoning</span>
          </summary>
          <p className="m-0 mt-1 text-sm leading-6 whitespace-pre-wrap text-muted-foreground">{entry.text}</p>
        </details>
      ) : entry.kind === "error" ? (
        <ErrorBlock text={entry.text} />
      ) : (
        <MessageText isPrompt={false} text={entry.text} />
      )}
    </div>
  );
}

/**
 * One row of the activity feed: a tool call with its result, a message, or a lifecycle note. Wide screens give time,
 * agent, and event their own columns; narrow ones put time and agent on one line above the event.
 */
export function AgentActivityEntry({
  entry,
  agent,
  isAgentShown,
  onSelectAgent,
}: IAgentActivityEntryProps): ReactElement {
  const time = new Date(entry.timestamp);
  const layoutClassName = isAgentShown
    ? "grid grid-cols-[minmax(0,1fr)] gap-x-3 lg:grid-cols-[4.5rem_11rem_minmax(0,1fr)]"
    : "grid grid-cols-[minmax(0,1fr)] gap-x-3 sm:grid-cols-[4.5rem_minmax(0,1fr)]";
  return (
    <li
      className={
        entry.kind === "lifecycle"
          ? `${layoutClassName} py-1`
          : `${layoutClassName} border-t border-border py-3 first:border-t-0`
      }
      data-kind={entry.kind}
      data-testid="AgentActivityEntry"
    >
      <div
        className={
          isAgentShown ? "flex min-w-0 items-center gap-2 lg:contents" : "flex min-w-0 items-center gap-2 sm:contents"
        }
      >
        <time
          className="flex min-h-6 shrink-0 items-center self-start text-xs leading-5 text-muted-foreground tabular-nums"
          dateTime={time.toISOString()}
          title={time.toLocaleString()}
        >
          {timeFormat.format(time)}
        </time>
        {isAgentShown ? <AgentCell agent={agent} onSelect={onSelectAgent} /> : null}
      </div>
      {entry.kind === "lifecycle" ? (
        <p className="m-0 flex min-h-6 min-w-0 items-center gap-1.5 text-xs leading-5 text-muted-foreground">
          <CircleDotIcon size={12} aria-hidden="true" />
          {entry.label}
          {entry.text ? <span className="truncate">· {entry.text}</span> : null}
        </p>
      ) : (
        <EntryBody entry={entry} />
      )}
    </li>
  );
}
