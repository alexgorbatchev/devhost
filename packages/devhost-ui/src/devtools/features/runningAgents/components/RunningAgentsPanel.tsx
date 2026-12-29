import { RelativeTime } from "@alexgorbatchev/shadcn";
import { ArrowUpRightIcon, BotIcon, LoaderCircleIcon } from "lucide-react";
import type { JSX } from "react";
import { Icon } from "../../../../components/ui/Icon";
import { cn } from "../../../../lib/utils";
import { ToolbarPopover } from "../../../shared/components/ToolbarPopover";
import type { RunningAgent } from "../../../shared/readRunningAgents";

const STATE_LABELS: Readonly<Record<RunningAgent["state"], string>> = {
  working: "Working",
  waiting: "Waiting for approval",
  idle: "Idle",
  unknown: "Running, state unknown",
};

const STATE_DOT_CLASS_NAMES: Readonly<Record<RunningAgent["state"], string>> = {
  working: "bg-success",
  waiting: "bg-warning ring-2 ring-warning/25",
  idle: "bg-faint",
  unknown: "bg-faint",
};

/** The checkout root needs no path: the panel already lists only agents in this checkout. */
const CHECKOUT_ROOT = ".";

function describeAgentState(agent: RunningAgent): string {
  const label = STATE_LABELS[agent.state];
  return agent.subdirectory === CHECKOUT_ROOT ? label : `${label} · ${agent.subdirectory}`;
}

interface IRunningAgentsPanelProps {
  agents: readonly RunningAgent[];
  /** Opens the activity page, on an origin application scripts cannot read. Empty hides the link. */
  activityURL: string;
}

/** Lists the agents in this checkout, including ones devhost did not start. It only reports: it sends nothing. */
export function RunningAgentsPanel({ agents, activityURL }: IRunningAgentsPanelProps): JSX.Element | null {
  if (agents.length === 0) return null;
  const isWorking = agents.some((agent) => agent.state === "working");
  return (
    <ToolbarPopover
      footer={
        activityURL === "" ? undefined : (
          <div className="px-2.5 py-2">
            <a
              className="relative touch-target inline-flex items-center gap-1 text-foreground underline decoration-faint underline-offset-2 hover:text-primary hover:decoration-primary"
              href={activityURL}
              rel="noreferrer"
              target="_blank"
            >
              <span>Watch Live Activity</span>
              <Icon glyph={ArrowUpRightIcon} size="sm" tone="muted" />
            </a>
          </div>
        )
      }
      panelLabel="Running agents"
      panelWidth="md"
      testId="RunningAgentsPanel"
      title="Agents in this checkout"
      triggerContent={
        <>
          <Icon glyph={isWorking ? LoaderCircleIcon : BotIcon} isSpinning={isWorking} />
          <span className="mr-auto hidden group-data-[toolbar-layout=mobile]/toolbar:inline">Agents</span>
          {agents.length}
        </>
      }
      triggerLabel={`Running agents: ${agents.length}`}
    >
      <ul className="m-0 list-none p-0">
        {agents.map((agent) => (
          <li
            key={agent.key}
            className="flex items-start gap-2 px-2.5 py-2 not-first:border-t"
            data-testid="RunningAgentsPanel--agent"
          >
            <span
              aria-hidden="true"
              className={cn("mt-1.5 size-2 shrink-0 rounded-full", STATE_DOT_CLASS_NAMES[agent.state])}
              data-state={agent.state}
            />
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <p className="m-0 font-semibold [overflow-wrap:anywhere]">
                {agent.harness}
                {agent.name ? ` · ${agent.name}` : ""}
                {agent.isOwned ? " · this chat" : ""}
              </p>
              <p
                className={cn(
                  "m-0 [overflow-wrap:anywhere]",
                  agent.state === "waiting" ? "text-warning" : "text-muted-foreground",
                )}
              >
                {describeAgentState(agent)} · {/* A clock ahead of this one still reads as the past. */}
                <RelativeTime value={Math.min(agent.lastActivity, Date.now())} />
              </p>
            </div>
          </li>
        ))}
      </ul>
    </ToolbarPopover>
  );
}
