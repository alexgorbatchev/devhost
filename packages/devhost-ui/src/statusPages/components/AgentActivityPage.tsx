import {
  AssistantRuntimeProvider,
  useExternalStoreRuntime,
  type ThreadMessageLike,
  type ToolCallMessagePartProps,
} from "@assistant-ui/react";
import {
  Badge,
  DensityProvider,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
} from "@alexgorbatchev/shadcn";
import { Thread } from "@alexgorbatchev/shadcn/assistant-ui/native/thread";
import {
  ToolFallbackArgs,
  ToolFallbackContent,
  ToolFallbackResult,
  ToolFallbackRoot,
  ToolFallbackTrigger,
} from "@alexgorbatchev/shadcn/assistant-ui/native/tool-fallback-root";
import { ActivityIcon } from "lucide-react";
import { useMemo, useState, type ReactElement } from "react";
import type { RunningAgent } from "../../devtools/shared/readRunningAgents";
import { useActivityAgents } from "../hooks/useActivityAgents";
import { useAgentActivity } from "../hooks/useAgentActivity";
import { listActivityAgents, type IActivityAgent } from "../listActivityAgents";
import { projectActivityThread } from "../projectActivityThread";
import { summarizeToolInput } from "../summarizeToolInput";

interface IAgentActivityPageProps {
  title: string;
  streamURL: string;
  agentsURL: string;
}

interface IActivityTranscriptProps {
  agent: IActivityAgent;
  messages: readonly ThreadMessageLike[];
}

const STATE_LABELS: Readonly<Record<RunningAgent["state"], string>> = {
  working: "Working",
  waiting: "Needs approval",
  idle: "Idle",
  unknown: "State unknown",
};

/** An agent the running list no longer reports. */
const STOPPED = "Not running";

/** The page only watches: nothing it shows can be answered from here. */
async function refuseMessages(): Promise<void> {
  throw new Error("Agent activity is read-only.");
}

/**
 * A tool call as Claude Code shows one: the tool with what it touched, as in `Bash(git status)`, and a mark for how it
 * went, opening to its arguments and output. A failed call shows as failed, which the default tool UI does not.
 */
function ActivityToolCall({
  toolName,
  args,
  argsText,
  result,
  isError,
  status,
}: ToolCallMessagePartProps): ReactElement {
  const summary = summarizeToolInput(args);
  return (
    <ToolFallbackRoot data-testid="ActivityToolCall">
      <ToolFallbackTrigger
        status={isError === true ? { type: "incomplete", reason: "error" } : status}
        toolName={summary === "" ? toolName : `${toolName}(${summary})`}
      />
      <ToolFallbackContent>
        <ToolFallbackArgs argsText={argsText} />
        <ToolFallbackResult result={result} />
      </ToolFallbackContent>
    </ToolFallbackRoot>
  );
}

/** The selected session as a conversation, rendered by the same Thread as devhost's own chat. */
function ActivityTranscript({ agent, messages }: IActivityTranscriptProps): ReactElement {
  const runtime = useExternalStoreRuntime<ThreadMessageLike>({
    messages,
    convertMessage: (message) => message,
    isRunning: agent.state === "working",
    isDisabled: true,
    onNew: refuseMessages,
  });
  // An empty Thread of a working agent shows only a running dot; until there is something to show, say what will.
  if (messages.length === 0)
    return (
      <Empty>
        <EmptyHeader>
          <EmptyTitle>Waiting for {agent.label}</EmptyTitle>
          <EmptyDescription>
            What it does from now on appears here. Nothing from before this page opened is shown.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <Thread autoFocus={false} components={{ ToolFallback: ActivityToolCall }} emptyComposerPosition="bottom" />
    </AssistantRuntimeProvider>
  );
}

/**
 * Shows what the checkout's agents do as they do it, like a chat app: sessions on the side, the selected one as a
 * conversation. This page is served only on the control server's own origin: events can hold anything an agent read,
 * and no application's scripts share that origin.
 */
export function AgentActivityPage({ title, streamURL, agentsURL }: IAgentActivityPageProps): ReactElement {
  const { events, isConnected } = useAgentActivity(streamURL);
  const { agents: running, isLoaded } = useActivityAgents(agentsURL);
  const [chosenAgent, setChosenAgent] = useState<string | null>(null);
  const agents = useMemo(() => listActivityAgents(events, running), [events, running]);
  // Until a session is chosen, follow the one that acted last.
  const latestAgent = events[0] === undefined ? agents[0]?.key : `${events[0].harness}:${events[0].pid}`;
  const selected = agents.find((agent) => agent.key === (chosenAgent ?? latestAgent));
  const messages = useMemo(
    () => (selected === undefined ? [] : projectActivityThread(events, selected.key, selected.state === "working")),
    [events, selected],
  );
  const status = selected?.state === undefined ? STOPPED : STATE_LABELS[selected.state];

  return (
    <DensityProvider touchOnMobile render={<div className="contents" />} data-testid="AgentActivityPage">
      <SidebarProvider>
        <Sidebar>
          <SidebarHeader>
            <div className="flex items-center gap-2 px-2 pt-1">
              <ActivityIcon size={16} aria-hidden="true" />
              <h1 id="title" className="m-0 flex-1 text-sm font-semibold">
                {title}
              </h1>
              <Badge aria-live="polite" role="status" variant="outline">
                <span
                  aria-hidden="true"
                  className={
                    isConnected ? "size-1.5 rounded-full bg-(--dh-ok)" : "size-1.5 rounded-full bg-(--dh-warn)"
                  }
                />
                {isConnected ? "Live" : "Reconnecting"}
              </Badge>
            </div>
          </SidebarHeader>
          <SidebarContent>
            <SidebarGroup>
              <SidebarGroupLabel>Sessions</SidebarGroupLabel>
              <SidebarGroupContent>
                {agents.length === 0 ? (
                  <p className="m-0 px-2 text-xs text-muted-foreground">
                    {isLoaded ? "No agents are running in this checkout." : "Looking for agents…"}
                  </p>
                ) : (
                  <SidebarMenu>
                    {agents.map((agent) => (
                      <SidebarMenuItem key={agent.key}>
                        <SidebarMenuButton
                          isActive={agent.key === selected?.key}
                          size="lg"
                          title={agent.detail}
                          onClick={(): void => setChosenAgent(agent.key)}
                        >
                          <span
                            aria-hidden="true"
                            className={`size-2 shrink-0 rounded-full ring-1 ring-foreground/50 ${agent.toneClassName}`}
                          />
                          <span className="flex min-w-0 flex-col">
                            {/* The suffix tells same-harness sessions apart, so the name gives way to it. */}
                            <span className="flex min-w-0 items-center gap-1">
                              <span className="truncate">{agent.shortLabel}</span>
                              {agent.suffix === undefined ? null : (
                                <span className="shrink-0 text-muted-foreground tabular-nums">{agent.suffix}</span>
                              )}
                            </span>
                            <span
                              className={
                                agent.state === "waiting"
                                  ? "truncate text-xs font-semibold text-(--dh-warn)"
                                  : agent.state === "working"
                                    ? "truncate text-xs text-(--dh-ok)"
                                    : "truncate text-xs text-muted-foreground"
                              }
                            >
                              {agent.state === undefined ? STOPPED : STATE_LABELS[agent.state]}
                            </span>
                          </span>
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                    ))}
                  </SidebarMenu>
                )}
              </SidebarGroupContent>
            </SidebarGroup>
          </SidebarContent>
          <SidebarFooter>
            <p className="m-0 px-2 text-xs text-muted-foreground">Only activity since this page opened is shown.</p>
          </SidebarFooter>
        </Sidebar>
        <SidebarInset>
          <div className="flex h-svh min-h-0 flex-col">
            <header className="flex h-12 shrink-0 items-center gap-2 border-b border-border px-3">
              <SidebarTrigger />
              {selected === undefined ? (
                <span className="text-sm text-muted-foreground">No session selected</span>
              ) : (
                <>
                  <h2 className="m-0 min-w-0 truncate text-sm font-semibold" title={selected.detail}>
                    {selected.label}
                  </h2>
                  <span
                    className={
                      selected.state === "waiting"
                        ? "flex shrink-0 items-center gap-1.5 text-xs font-semibold text-(--dh-warn)"
                        : "flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground"
                    }
                    data-testid="AgentActivityPage--state"
                  >
                    <span
                      aria-hidden="true"
                      className={
                        selected.state === "working"
                          ? "size-1.5 animate-pulse rounded-full bg-(--dh-ok)"
                          : "size-1.5 rounded-full bg-muted-foreground"
                      }
                    />
                    {status}
                  </span>
                </>
              )}
            </header>
            <div className="min-h-0 flex-1">
              {selected === undefined ? (
                <Empty>
                  <EmptyHeader>
                    <EmptyTitle>{isLoaded ? "Waiting for agents" : "Looking for agents"}</EmptyTitle>
                    <EmptyDescription>
                      Sessions of the agents working in this checkout appear on the side as soon as they do something.
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              ) : (
                <ActivityTranscript key={selected.key} agent={selected} messages={messages} />
              )}
            </div>
          </div>
        </SidebarInset>
      </SidebarProvider>
    </DensityProvider>
  );
}
