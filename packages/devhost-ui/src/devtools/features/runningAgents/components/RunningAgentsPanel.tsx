import { BotIcon, LoaderCircleIcon } from "lucide-react";
import type { JSX } from "react";
import { Icon } from "../../../../components/ui/Icon";
import { ToolbarPopover } from "../../../shared/components/ToolbarPopover";
import type { RunningAgent } from "../../../shared/readRunningAgents";
import { formatAgentActivity } from "../formatAgentActivity";

const STATE_LABELS: Readonly<Record<RunningAgent["state"], string>> = {
  working: "Working",
  waiting: "Waiting for approval",
  idle: "Idle",
  unknown: "Running, state unknown",
};

/** The checkout root needs no path: the panel already lists only agents in this checkout. */
const CHECKOUT_ROOT = ".";

function describeAgentStatus(agent: RunningAgent, now: number): string {
  const parts = [STATE_LABELS[agent.state]];
  if (agent.subdirectory !== CHECKOUT_ROOT) parts.push(agent.subdirectory);
  parts.push(formatAgentActivity(agent.lastActivity, now));
  return parts.join(" · ");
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
      panelLabel="Running agents"
      panelWidth="md"
      testId="RunningAgentsPanel"
      title="Agents in this checkout"
      triggerContent={
        <>
          <Icon glyph={isWorking ? LoaderCircleIcon : BotIcon} isSpinning={isWorking} />
          {agents.length}
        </>
      }
      triggerLabel={`Running agents: ${agents.length}`}
    >
      <ul className="m-0 list-none p-0">
        {agents.map((agent) => (
          <li
            key={agent.key}
            className="flex flex-col gap-0.5 px-2 py-1.5 not-first:border-t"
            data-testid="RunningAgentsPanel--agent"
          >
            <p className="m-0 font-semibold [overflow-wrap:anywhere]">
              {agent.harness}
              {agent.name ? ` · ${agent.name}` : ""}
              {agent.isOwned ? " · this chat" : ""}
            </p>
            <p className="m-0 text-muted-foreground [overflow-wrap:anywhere]">
              {describeAgentStatus(agent, Date.now())}
            </p>
          </li>
        ))}
      </ul>
      {activityURL === "" ? null : (
        <div className="border-t px-2 py-1.5">
          <a className="text-primary underline" href={activityURL} rel="noreferrer" target="_blank">
            Watch Live Activity
          </a>
        </div>
      )}
    </ToolbarPopover>
  );
}
