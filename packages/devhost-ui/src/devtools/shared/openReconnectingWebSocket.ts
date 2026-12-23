import { openReconnectingStream } from "@alexgorbatchev/shadcn/reconnecting-stream";

import { pristineWebSocket } from "./pristineFetch";

const initialReconnectDelayMilliseconds: number = 1_000;
const maximumReconnectDelayMilliseconds: number = 10_000;

type StreamEventHandler = () => void;
type StreamMessageHandler = (event: MessageEvent) => void;

export interface IReconnectingWebSocketHandlers {
  /**
   * The connection was lost, or the first one could not be made. Others are tried until one opens, unless this handler
   * closes the stream.
   */
  onDisconnect?: StreamEventHandler;
  /** The server ended the stream normally. It stays closed. */
  onEnd?: StreamEventHandler;
  onMessage: StreamMessageHandler;
  onOpen?: StreamEventHandler;
}

export interface IReconnectingWebSocket {
  /** Closes the stream for good; no handler runs after it. */
  close: () => void;
  /** Sends `data` over the current connection and reports whether there was an open one to send it over. */
  send: (data: string) => boolean;
}

/**
 * Opens a devtools control stream and keeps it open. A lost connection, such as devhost restarting or the machine
 * sleeping, is reopened after a delay that starts at one second, doubles with each failed attempt up to ten seconds,
 * and starts over once a connection opens. A stream the server closes normally stays closed: devhost does that
 * when what the stream served is over, and closes with "going away" when the stack stops.
 */
export function openReconnectingWebSocket(
  url: string,
  handlers: IReconnectingWebSocketHandlers,
): IReconnectingWebSocket {
  const stream = openReconnectingStream<WebSocket>({
    connect: () => pristineWebSocket(url),
    events: { message: handlers.onMessage },
    onOpen: (): void => handlers.onOpen?.(),
    onStateChange: (state): void => {
      if (state === "reconnecting") {
        handlers.onDisconnect?.();
      } else if (state === "ended") {
        handlers.onEnd?.();
      }
    },
    retryDelay: (failureCount: number): number =>
      Math.min(initialReconnectDelayMilliseconds * 2 ** (failureCount - 1), maximumReconnectDelayMilliseconds),
  });

  return {
    close: (): void => stream.close("devtools unmounted"),
    send: (data: string): boolean => {
      const websocket: WebSocket | null = stream.getSource();

      if (websocket === null || websocket.readyState !== WebSocket.OPEN) {
        return false;
      }

      websocket.send(data);

      return true;
    },
  };
}
