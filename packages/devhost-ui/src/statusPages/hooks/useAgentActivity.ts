import { useEffect, useState } from "react";
import { z } from "zod";
import { openReconnectingWebSocket } from "../../devtools/shared/openReconnectingWebSocket";
import { MAXIMUM_SHOWN_EVENTS } from "../constants";

const eventSchema = z.object({
  harness: z.string(),
  pid: z.number(),
  eventType: z.string(),
  timestamp: z.number(),
  role: z.string().optional(),
  toolName: z.string().optional(),
  toolInput: z.record(z.string(), z.string()).optional(),
  call: z.number().optional(),
  exitCode: z.number().optional(),
  text: z.string().optional(),
  isError: z.boolean().optional(),
});

export type AgentActivityEvent = z.infer<typeof eventSchema>;

/** An event in arrival order: `sequence` counts up from 1 for the life of the page. */
export type ReceivedAgentActivityEvent = AgentActivityEvent & { sequence: number };

interface IAgentActivityView {
  events: readonly ReceivedAgentActivityEvent[];
  isConnected: boolean;
}

/** Inserts by timestamp, newest first. An agent's session start can arrive after later events from another agent. */
function insertByTime(
  events: readonly ReceivedAgentActivityEvent[],
  event: ReceivedAgentActivityEvent,
): ReceivedAgentActivityEvent[] {
  const index = events.findIndex((current) => current.timestamp <= event.timestamp);
  const next = index === -1 ? [...events, event] : [...events.slice(0, index), event, ...events.slice(index)];
  return next.slice(0, MAXIMUM_SHOWN_EVENTS);
}

/** Streams the checkout's agent events, newest first. The server's watcher runs only while this connection is open. */
export function useAgentActivity(streamURL: string): IAgentActivityView {
  const [events, setEvents] = useState<readonly ReceivedAgentActivityEvent[]>([]);
  const [isConnected, setIsConnected] = useState(false);
  useEffect(() => {
    let sequence = 0;
    const stream = openReconnectingWebSocket(streamURL, {
      onOpen: () => setIsConnected(true),
      onMessage(message): void {
        if (typeof message.data !== "string") return;
        sequence += 1;
        const event = { ...eventSchema.parse(JSON.parse(message.data)), sequence };
        setEvents((current) => insertByTime(current, event));
      },
      onDisconnect: () => setIsConnected(false),
      onEnd: () => setIsConnected(false),
    });
    return () => stream.close();
  }, [streamURL]);
  return { events, isConnected };
}
