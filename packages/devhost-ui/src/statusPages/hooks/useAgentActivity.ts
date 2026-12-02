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
  stopReason: z.string().optional(),
  text: z.string().optional(),
  isError: z.boolean().optional(),
});

export type AgentActivityEvent = z.infer<typeof eventSchema>;

/** An event in arrival order: `sequence` counts up from 1 for the life of the page. */
export type ReceivedAgentActivityEvent = AgentActivityEvent & { sequence: number };

interface IAgentActivityView {
  events: readonly ReceivedAgentActivityEvent[];
  isConnected: boolean;
  /** Every event received since the page opened, including those the bounded list has dropped. */
  receivedCount: number;
  /** The list holds the newest events only, and older ones have rolled out since it was last cleared. */
  hasDroppedEvents: boolean;
  /** Empties the list and returns what puts it back, merged with whatever arrived since. */
  clear: () => VoidFunction;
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
  const [receivedCount, setReceivedCount] = useState(0);
  const [receivedAtClear, setReceivedAtClear] = useState(0);
  useEffect(() => {
    let sequence = 0;
    const stream = openReconnectingWebSocket(streamURL, {
      onOpen: () => setIsConnected(true),
      onMessage(message): void {
        if (typeof message.data !== "string") return;
        sequence += 1;
        const event = { ...eventSchema.parse(JSON.parse(message.data)), sequence };
        setEvents((current) => insertByTime(current, event));
        setReceivedCount(sequence);
      },
      onDisconnect: () => setIsConnected(false),
      onEnd: () => setIsConnected(false),
    });
    return () => stream.close();
  }, [streamURL]);
  return {
    events,
    isConnected,
    receivedCount,
    hasDroppedEvents: receivedCount - receivedAtClear > events.length,
    clear: (): VoidFunction => {
      const cleared = events;
      const clearedAt = receivedAtClear;
      setEvents([]);
      setReceivedAtClear(receivedCount);
      return (): void => {
        setEvents((current) => cleared.reduce(insertByTime, [...current]));
        setReceivedAtClear(clearedAt);
      };
    },
  };
}
