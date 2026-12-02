import { fn } from "storybook/test";
import { createMockWebSocket, type IMockWebSocketConnection } from "../../../../test-support/createMockWebSocket";
import type { AgentActivityEvent } from "../../hooks/useAgentActivity";
import type { IRecoveryClient } from "../../types";
import { fixture_state } from "./fixtures";
import "../../statusPages.css";

export function createStoryClient(): IRecoveryClient {
  return {
    readStatus: fn(async () => fixture_state),
    readWorktrees: fn(async () => fixture_state.repositories),
    probe: fn(async () => false),
    restart: fn(async () => {}),
    switchWorktree: fn(async () => {}),
    reload: fn(),
  };
}

let agentActivityConnection: IMockWebSocketConnection | null = null;

export const ACTIVITY_STORY_AGENTS_URL = "/__devhost__/agents?chatTarget=project";

/** The agents the activity stories' running agents list reports. */
export const ACTIVITY_STORY_AGENTS = [
  {
    key: "claude-code:11",
    harness: "claude-code",
    state: "working",
    name: "devhost: fix heading",
    subdirectory: ".",
    lastActivity: 1,
    isOwned: false,
  },
  {
    key: "codex:12",
    harness: "codex",
    state: "waiting",
    name: "devhost: relay latency",
    subdirectory: "apps/api",
    lastActivity: 1,
    isOwned: false,
  },
] as const;

/**
 * Replaces the page's WebSocket with a stream a story feeds through `sendAgentActivity`, and answers the running
 * agents list with `ACTIVITY_STORY_AGENTS`.
 */
export function installAgentActivityStream(): VoidFunction {
  const originalWebSocket = globalThis.WebSocket;
  const originalFetch = globalThis.fetch;
  Reflect.set(
    globalThis,
    "WebSocket",
    createMockWebSocket((connection) => {
      agentActivityConnection = connection;
    }),
  );
  Reflect.set(
    globalThis,
    "fetch",
    async (input: Parameters<typeof fetch>[0], init?: RequestInit): Promise<Response> => {
      if (String(input).startsWith(ACTIVITY_STORY_AGENTS_URL))
        return new Response(JSON.stringify({ agents: ACTIVITY_STORY_AGENTS }), {
          headers: { "content-type": "application/json" },
        });
      return originalFetch(input, init);
    },
  );
  return () => {
    agentActivityConnection = null;
    Reflect.set(globalThis, "WebSocket", originalWebSocket);
    Reflect.set(globalThis, "fetch", originalFetch);
  };
}

export function sendAgentActivity(event: AgentActivityEvent): void {
  if (agentActivityConnection === null) throw new Error("The activity stream is not connected.");
  agentActivityConnection.send(event);
}
