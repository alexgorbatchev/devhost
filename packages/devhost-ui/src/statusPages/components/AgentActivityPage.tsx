import {
  Badge,
  Button,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
  NativeSelect,
  NativeSelectOption,
} from "@alexgorbatchev/shadcn";
import { ActivityIcon, PauseIcon, PlayIcon, Trash2Icon, TriangleAlertIcon, Undo2Icon } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState, type ReactElement } from "react";
import type { RunningAgent } from "../../devtools/shared/readRunningAgents";
import { foldAgentActivity } from "../foldAgentActivity";
import { useActivityAgents } from "../hooks/useActivityAgents";
import { MAXIMUM_SHOWN_EVENTS } from "../constants";
import { useAgentActivity, type ReceivedAgentActivityEvent } from "../hooks/useAgentActivity";
import { describeUnlistedAgent, listActivityAgents, type IActivityAgent } from "../listActivityAgents";
import { AgentActivityEntry } from "./AgentActivityEntry";

interface IAgentActivityPageProps {
  title: string;
  message: string;
  streamURL: string;
  agentsURL: string;
}

/** What a paused page keeps showing: rows, agents, and counts as they were when paused. */
interface IFrozenFeed {
  events: readonly ReceivedAgentActivityEvent[];
  agents: readonly IActivityAgent[];
  receivedCount: number;
}

interface IAgentFilterProps {
  agents: readonly IActivityAgent[];
  eventCount: number;
  selectedAgent: string | null;
  onSelect: (key: string | null) => void;
  /** Counts filters chosen from a row; each change moves focus to the filter control. */
  focusRequest: number;
}

const STATE_LABELS: Readonly<Record<RunningAgent["state"], string>> = {
  working: "working",
  waiting: "needs approval",
  idle: "idle",
  unknown: "state unknown",
};

/** More agents than this would wrap the chip row, so the filter becomes a select. */
const MAXIMUM_CHIPS = 4;
/** How long Clear all can be undone. */
const UNDO_CLEAR_MS = 10_000;

const COUNT_CLASS_NAME = "rounded-sm bg-muted px-1.5 text-xs text-muted-foreground tabular-nums";
const ALL_AGENTS = "";

/**
 * Chips on wider screens while a few agents fit one row; otherwise, and on a phone, a select, so the sticky header
 * never grows with the number of sessions.
 */
function AgentFilter({ agents, eventCount, selectedAgent, onSelect, focusRequest }: IAgentFilterProps): ReactElement {
  const selectId = useId();
  const container = useRef<HTMLDivElement>(null);
  const waitingCount = agents.filter((agent) => agent.state === "waiting").length;
  const hasChips = agents.length <= MAXIMUM_CHIPS;
  // A filter chosen from a row removes the button that had focus, so focus moves to the control now showing it.
  useEffect(() => {
    if (focusRequest === 0) return;
    const controls = container.current?.querySelectorAll<HTMLElement>("select, [aria-pressed='true']") ?? [];
    [...controls].find((control) => control.offsetParent !== null)?.focus();
  }, [focusRequest]);
  return (
    <div ref={container} className="flex flex-col" data-testid="AgentFilter">
      <div className={hasChips ? "flex items-center gap-2 sm:hidden" : "flex items-center gap-2"}>
        <label className="shrink-0 text-xs text-muted-foreground" htmlFor={selectId}>
          Agent
        </label>
        <NativeSelect
          id={selectId}
          size="sm"
          value={selectedAgent ?? ALL_AGENTS}
          onChange={(event): void => onSelect(event.target.value === ALL_AGENTS ? null : event.target.value)}
        >
          <NativeSelectOption value={ALL_AGENTS}>All agents · {eventCount} events</NativeSelectOption>
          {agents.map((agent) => (
            <NativeSelectOption key={agent.key} value={agent.key}>
              {agent.label}
              {agent.suffix === undefined ? "" : ` ${agent.suffix}`}
              {agent.state === "waiting" ? " — needs approval" : ""} · {agent.eventCount} events
            </NativeSelectOption>
          ))}
        </NativeSelect>
        {waitingCount === 0 ? null : (
          <span className="flex shrink-0 items-center gap-1 text-xs font-semibold text-(--dh-warn)">
            <TriangleAlertIcon size={12} aria-hidden="true" />
            {waitingCount} {waitingCount === 1 ? "needs" : "need"} approval
          </span>
        )}
      </div>
      <div
        aria-label="Show activity from"
        className={hasChips ? "hidden items-center gap-2 sm:flex" : "hidden"}
        role="group"
      >
        <Button
          aria-pressed={selectedAgent === null}
          size="sm"
          variant={selectedAgent === null ? "secondary" : "ghost"}
          onClick={(): void => onSelect(null)}
        >
          All agents
          <span className={COUNT_CLASS_NAME}>{eventCount} events</span>
        </Button>
        {agents.map((agent) => (
          <Button
            key={agent.key}
            aria-pressed={selectedAgent === agent.key}
            size="sm"
            title={`${agent.detail} · ${agent.eventCount} events`}
            variant={selectedAgent === agent.key ? "secondary" : "ghost"}
            onClick={(): void => onSelect(selectedAgent === agent.key ? null : agent.key)}
          >
            <span
              aria-hidden="true"
              className={`size-2 shrink-0 rounded-full ring-1 ring-foreground/25 ${agent.toneClassName}`}
            />
            <span className="max-w-64 truncate">{agent.shortLabel}</span>
            {agent.suffix === undefined ? null : <span className="text-muted-foreground">{agent.suffix}</span>}
            {agent.state === "waiting" ? (
              <span className="flex items-center gap-1 font-semibold text-(--dh-warn)">
                <TriangleAlertIcon size={12} aria-hidden="true" />
                {STATE_LABELS.waiting}
              </span>
            ) : agent.state === undefined ? null : (
              <span className="text-muted-foreground">· {STATE_LABELS[agent.state]}</span>
            )}
            <span className={COUNT_CLASS_NAME}>{agent.eventCount}</span>
          </Button>
        ))}
      </div>
    </div>
  );
}

/**
 * Shows what agents do as they do it. This page is served only on the control server's own origin: events can hold
 * anything an agent read, and no application's scripts share that origin.
 */
export function AgentActivityPage({ title, message, streamURL, agentsURL }: IAgentActivityPageProps): ReactElement {
  const { events, isConnected, receivedCount, hasDroppedEvents, clear } = useAgentActivity(streamURL);
  const { agents: running, isLoaded } = useActivityAgents(agentsURL);
  const [focusRequest, setFocusRequest] = useState(0);
  const [undoClear, setUndoClear] = useState<VoidFunction | null>(null);
  useEffect(() => {
    if (undoClear === null) return;
    const timer = setTimeout(() => setUndoClear(null), UNDO_CLEAR_MS);
    return () => clearTimeout(timer);
  }, [undoClear]);
  const [selectedAgent, setSelectedAgent] = useState<string | null>(null);
  // Pausing keeps its own copy, so events the bounded live list drops meanwhile stay readable.
  const [frozen, setFrozen] = useState<IFrozenFeed | null>(null);
  const [openedAt] = useState(() => Date.now());

  const liveAgents = useMemo(() => listActivityAgents(events, running), [events, running]);
  const agents = frozen?.agents ?? liveAgents;
  const shownEvents = frozen?.events ?? events;
  const agentsByKey = useMemo(() => new Map(agents.map((agent) => [agent.key, agent])), [agents]);
  const isSelected = (event: ReceivedAgentActivityEvent): boolean =>
    selectedAgent === null || `${event.harness}:${event.pid}` === selectedAgent;
  const entries = useMemo(
    () =>
      foldAgentActivity(
        shownEvents.filter((event) => selectedAgent === null || `${event.harness}:${event.pid}` === selectedAgent),
        openedAt,
      ),
    [shownEvents, selectedAgent, openedAt],
  );
  const newWhilePaused = frozen === null ? 0 : receivedCount - frozen.receivedCount;
  // What Resume would add to the rows in view, which a filter narrows.
  const newShownWhilePaused =
    frozen === null ? 0 : events.filter((event) => event.sequence > frozen.receivedCount && isSelected(event)).length;
  const isAgentShown = selectedAgent === null && agents.length > 1;
  const selected = selectedAgent === null ? undefined : agentsByKey.get(selectedAgent);
  const selectAgentFromRow = (key: string): void => {
    setSelectedAgent(key === selectedAgent ? null : key);
    setFocusRequest((count) => count + 1);
  };

  return (
    <main
      data-testid="AgentActivityPage"
      className="mx-auto flex min-h-svh w-full max-w-5xl flex-col gap-4 px-4 pb-6 sm:px-6 wrap-anywhere"
    >
      <header className="sticky top-0 z-10 -mx-4 flex flex-col gap-2 border-b border-border bg-background px-4 pt-4 pb-3 sm:-mx-6 sm:gap-3 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <div className="flex items-center gap-3">
            <ActivityIcon size={20} aria-hidden="true" />
            <h1 id="title" className="m-0 text-2xl font-semibold tracking-tight">
              {title}
            </h1>
            <Badge aria-live="polite" role="status" variant={isConnected ? "success" : "warning"}>
              {isConnected ? "Live" : "Reconnecting"}
            </Badge>
            {/* Pausing freezes the rows, not the connection: both states show, so a pause never hides an outage. */}
            {frozen === null ? null : <Badge variant="secondary">Paused</Badge>}
            {/* The count changes with every event, so it stays out of the announced status. */}
            {frozen === null ? null : (
              <span className="text-xs text-muted-foreground tabular-nums">
                {selectedAgent === null
                  ? `${newWhilePaused} new`
                  : `${newShownWhilePaused} new here · ${newWhilePaused} in all`}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <Button
              aria-pressed={frozen !== null}
              size="sm"
              variant={frozen === null ? "outline" : "default"}
              onClick={(): void => setFrozen(frozen === null ? { events, agents: liveAgents, receivedCount } : null)}
            >
              {frozen === null ? <PauseIcon data-icon="inline-start" /> : <PlayIcon data-icon="inline-start" />}
              {frozen === null ? "Pause" : "Resume"}
            </Button>
            {undoClear === null ? (
              <Button
                disabled={shownEvents.length === 0}
                size="sm"
                variant="ghost"
                onClick={(): void => {
                  const restoreEvents = clear();
                  // Undo puts back what Clear removed and nothing else: a paused page gets its paused rows back and
                  // stays paused, and only Resume brings in what arrived meanwhile.
                  const paused = frozen;
                  setUndoClear(() => (): void => {
                    restoreEvents();
                    if (paused !== null) setFrozen(paused);
                  });
                  // A paused page stays paused, now holding nothing; what arrives meanwhile still counts.
                  if (paused !== null)
                    setFrozen({
                      events: [],
                      agents: paused.agents.map((agent) => ({ ...agent, eventCount: 0 })),
                      receivedCount,
                    });
                }}
              >
                <Trash2Icon data-icon="inline-start" />
                Clear all
              </Button>
            ) : (
              <Button
                size="sm"
                variant="outline"
                onClick={(): void => {
                  undoClear();
                  setUndoClear(null);
                }}
              >
                <Undo2Icon data-icon="inline-start" />
                Undo clear
              </Button>
            )}
          </div>
        </div>
        {isConnected || frozen !== null ? (
          <p className="m-0 text-xs text-muted-foreground sm:text-sm">
            <span className="hidden sm:inline">{message} </span>Only activity since this page opened is shown.
          </p>
        ) : (
          <p className="m-0 text-xs font-semibold text-(--dh-warn) sm:text-sm">
            Connection lost. New activity appears once it reconnects; the events below stay.
          </p>
        )}
        {agents.length > 0 ? (
          <AgentFilter
            agents={agents}
            eventCount={shownEvents.length}
            focusRequest={focusRequest}
            selectedAgent={selectedAgent}
            onSelect={setSelectedAgent}
          />
        ) : null}
      </header>
      {entries.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>
              {frozen !== null
                ? "Paused"
                : selected !== undefined
                  ? `Nothing from ${selected.label} yet`
                  : isLoaded
                    ? "Waiting for activity"
                    : "Checking for agents"}
            </EmptyTitle>
            <EmptyDescription>
              {frozen !== null
                ? newShownWhilePaused === 0
                  ? "Nothing new for this view yet. Resume to follow it live."
                  : `${newShownWhilePaused} new ${newShownWhilePaused === 1 ? "event is" : "events are"} waiting. Resume to show them.`
                : selected !== undefined
                  ? "Its events appear here as it works."
                  : !isLoaded
                    ? "Looking for agents running in this checkout."
                    : agents.length === 0
                      ? "No agents are running in this checkout. Events appear here as soon as one starts working; nothing from before this page opened is shown."
                      : `Watching ${agents.length} ${agents.length === 1 ? "agent" : "agents"}. Events appear here as they work; nothing from before this page opened is shown.`}
            </EmptyDescription>
          </EmptyHeader>
          {selected === undefined ? null : (
            <EmptyContent>
              <Button size="sm" variant="outline" onClick={(): void => setSelectedAgent(null)}>
                Show all agents
              </Button>
            </EmptyContent>
          )}
        </Empty>
      ) : (
        <ol aria-label="Activity, newest first" className="m-0 flex list-none flex-col p-0">
          {entries.map((entry) => (
            <AgentActivityEntry
              key={entry.key}
              agent={agentsByKey.get(entry.agentKey) ?? describeUnlistedAgent(entry.harness, entry.pid)}
              entry={entry}
              isAgentShown={isAgentShown}
              onSelectAgent={(): void => selectAgentFromRow(entry.agentKey)}
            />
          ))}
          {hasDroppedEvents && frozen === null ? (
            <li className="py-3 text-center text-xs text-muted-foreground" data-testid="AgentActivityPage--dropped">
              Older activity has rolled out. This page keeps the newest {MAXIMUM_SHOWN_EVENTS} events.
            </li>
          ) : null}
        </ol>
      )}
    </main>
  );
}
