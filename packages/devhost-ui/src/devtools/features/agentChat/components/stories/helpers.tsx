import type { IChatQuestionSelection } from "../../questions/types";
import { getChatQuestionAnswers } from "../../questions/getChatQuestionAnswers";
import { DevtoolsTopLayer } from "../../../../shared/components/DevtoolsTopLayer";
import { ToolbarPopover } from "../../../../shared/components/ToolbarPopover";
import { DevtoolsToolbar } from "../../../../shared/components/DevtoolsToolbar";
import { renderDevtoolsInStoryShadowRoot } from "../../../../shared/components/stories/helpers";
import { PageChat } from "../PageChat";
import { fixture_codexQuestion } from "../../questions/components/stories/fixtures";
import { DensityProvider, PortalProvider } from "@alexgorbatchev/shadcn";
import { useRef, useState, type JSX, type ReactElement } from "react";
import type { ChatRequestId, ChatSentState, IChatEvent, IChatPendingRequest, IChatSession } from "../../types";
import { ApprovalRequests } from "../ApprovalRequests";
import { ChatApprovalRequest } from "../ChatApprovalRequest";
import { ChatQuestionRequest } from "../../questions/components/ChatQuestionRequest";
import { ChatQuestionField } from "../../questions/components/ChatQuestionField";
import { readChatApproval } from "../../readChatApproval";
import { readChatQuestions } from "../../readChatQuestions";
import type { FetchFunction } from "../../../../shared/pristineFetch";
import type { DevtoolsPosition } from "../../../../shared/devtoolsConfig";
import type { RunningAgent } from "../../../../shared/readRunningAgents";
import type { ChatTarget } from "../../../../shared/types";
import { useAgentChat } from "../../hooks/useAgentChat";
import { AgentChatPanel } from "../AgentChatPanel";
import { AssistantRuntimeProvider, useExternalStoreRuntime, type ThreadMessageLike } from "@assistant-ui/react";
import { Thread } from "@alexgorbatchev/shadcn/assistant-ui/native/thread";
import { ChatUserText } from "../ChatUserText";
import { App } from "../../../../components/App";
import { DEVTOOLS_INJECTED_CONFIG_GLOBAL_NAME } from "../../../../shared/constants";
import { createMockWebSocket, type IMockWebSocketConnection } from "../../../../../../test-support/createMockWebSocket";
import { fixture_devhostSession, fixture_reloadEvents, fixture_reloadSession } from "./fixtures";
import { expect, userEvent, waitFor, within } from "storybook/test";
import type { IAnnotationPoint } from "../../../visualAnnotations/types";
import { nativeStoryInput as nativeUserEvent } from "../../../../../../test-support/nativeStoryInput";
import { z } from "zod";

/** Opens a toolbar popup and returns the rectangle it opens at, then closes it. */
export async function readToolbarPopupRectangle(canvasElement: HTMLElement): Promise<DOMRect> {
  const canvas = within(canvasElement);
  await userEvent.click(await canvas.findByRole("button", { name: "Running agents: 1" }));
  const popup = await canvas.findByRole("region", { name: "Running agents" });
  await waitFor(() => expect(popup.matches(":popover-open")).toBe(true));
  const rectangle = popup.getBoundingClientRect();
  await userEvent.keyboard("{Escape}");
  return rectangle;
}

/** Opens the saved session through the same controls as a user. */
export async function openSavedChatConversation(canvasElement: HTMLElement): Promise<void> {
  const canvas = within(canvasElement);
  await userEvent.click(canvas.getByRole("button", { name: "Chat" }));
  await userEvent.click(canvas.getByRole("button", { name: "Chat Settings" }));
  await chooseChatSetting(canvas, "Conversation", "codex · saved-conversation");
  await userEvent.keyboard("{Escape}");
  await canvas.findByText("codex · idle");
  await userEvent.click(canvas.getByRole("button", { name: "Expand Chat" }));
  await canvas.findByRole("button", { name: "New Conversation" });
}

/** The page annotations' drawing canvas, which follows an open host modal into an annotation host inside it. */
export function readModalAnnotationCanvas(modal: HTMLElement): HTMLElement {
  for (const host of modal.querySelectorAll("[data-devhost-annotation-host]")) {
    const layer = host.shadowRoot?.querySelector<HTMLElement>("[data-devhost-annotation-layer]");
    const canvas = layer ? within(layer).queryByRole("img", { name: "Annotation drawing canvas" }) : null;
    if (canvas !== null) return canvas;
  }
  throw new Error("The host modal holds no annotation drawing canvas.");
}

/** Opens the Chat Settings select named `setting` and clicks its `option`, as a user does. */
export async function chooseChatSetting(
  canvas: ReturnType<typeof within>,
  setting: string,
  option: string,
): Promise<void> {
  await userEvent.click(canvas.getByRole("combobox", { name: setting }));
  await userEvent.click(await canvas.findByRole("option", { name: option }));
  await waitFor(() => expect(canvas.queryByRole("listbox")).toBeNull());
}

export function readChatViewport(panel: HTMLElement): HTMLDivElement {
  const viewport = panel.querySelector<HTMLDivElement>('[data-slot="aui_thread-viewport"]');
  if (!viewport) throw new Error("The native chat viewport has not mounted.");
  return viewport;
}

export function isChatViewportAtBottom(viewport: HTMLDivElement): boolean {
  return viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop <= 1;
}

// The chat stream the reload server last accepted, so a story can deliver live events after the replay.
let liveChatConnection: IMockWebSocketConnection | null = null;
let liveChatStatus: IChatSession["status"] = fixture_reloadSession.status;
let liveChatEvents: IChatEvent[] = [];
let liveAgents: readonly RunningAgent[] = [];
let savedChatPanelPosition: unknown = null;

/** The panel position the server holds, which a page restores when it loads. */
export function saveChatPanelPosition(position: unknown): void {
  savedChatPanelPosition = position;
}

export function readSavedChatPanelPosition(): unknown {
  return savedChatPanelPosition;
}

/** Sets the running agents the server reports, which take effect on the next list. */
export function reportRunningAgents(agents: readonly RunningAgent[]): void {
  liveAgents = agents;
}

/** Delivers a completed agent reply, `Live reply <sequence>.`, to the saved conversation. */
export function deliverChatReply(sequence: number): void {
  if (!liveChatConnection) throw new Error("The chat stream is not connected.");
  liveChatConnection.send({
    type: "event",
    sessionId: fixture_reloadSession.id,
    sequence,
    payload: {
      method: "item/completed",
      params: { item: { type: "agentMessage", id: `live-${sequence}`, text: `Live reply ${sequence}.` } },
    },
  });
}

/** Reports a new status for the saved conversation, as the server does when a turn starts or ends. */
/** Delivers a session status, with the reason the server gives when a session fails. */
export function deliverChatStatus(status: IChatSession["status"], error?: string): void {
  if (!liveChatConnection) throw new Error("The chat stream is not connected.");
  liveChatStatus = status;
  liveChatConnection.send({
    type: "state",
    sessionId: fixture_reloadSession.id,
    session: { ...fixture_reloadSession, status, ...(error === undefined ? {} : { error }) },
    pendingRequestIds: [],
  });
}

/** Delivers a native frame, which the server retains and replays to a page that reloads. */
export function deliverChatFrame(payload: unknown): void {
  if (!liveChatConnection) throw new Error("The chat stream is not connected.");
  const event: IChatEvent = { sequence: liveChatEvents.length + 1, payload };
  liveChatEvents.push(event);
  liveChatConnection.send({ type: "event", sessionId: fixture_reloadSession.id, ...event });
}

/** The commands the client has sent over the chat stream, oldest first. */
export function readSentChatCommands(): unknown[] {
  if (!liveChatConnection) throw new Error("The chat stream is not connected.");
  return liveChatConnection.readSentFrames().map((frame) => JSON.parse(String(frame)));
}

export function acknowledgeChatSend(commandId: string, error?: string, delivery?: ChatSentState): void {
  if (!liveChatConnection) throw new Error("The chat stream is not connected.");
  liveChatConnection.send({ type: "command_result", sessionId: fixture_reloadSession.id, commandId, error, delivery });
}

export async function copyChatImage(): Promise<void> {
  await nativeUserEvent.prepareClipboard();
  const canvas = document.createElement("canvas");
  canvas.width = 2;
  canvas.height = 2;
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((value) => {
      if (value) resolve(value);
      else reject(new Error("Unable to create clipboard image"));
    }, "image/png"),
  );
  await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
}

/** The injected app inside a devtools shadow root, as `renderDevtools` mounts it on a page. */
export function InjectedChatScene(): JSX.Element {
  return renderDevtoolsInStoryShadowRoot(<App />);
}

export function ChatReloadScene(): JSX.Element {
  const [generation, setGeneration] = useState(0);
  return (
    <div>
      <button type="button" onClick={() => setGeneration((value) => value + 1)}>
        Reload devtools
      </button>
      <App key={generation} />
    </div>
  );
}

/** Serves the saved conversation; its stream replays `events` first. */
export function installChatReloadServer(
  events: readonly IChatEvent[] = fixture_reloadEvents,
  devhostSourceRootPath = "",
  initialSessions: readonly IChatSession[] = [fixture_reloadSession],
  position: DevtoolsPosition = "bottom-right",
): VoidFunction {
  const restoreCatalog = installPageChatCatalog();
  const catalogFetch = globalThis.fetch;
  const originalWebSocket = globalThis.WebSocket;
  liveChatStatus = fixture_reloadSession.status;
  liveChatEvents = [...events];
  const originalConfig: unknown = Reflect.get(globalThis, DEVTOOLS_INJECTED_CONFIG_GLOBAL_NAME);
  Reflect.set(globalThis, DEVTOOLS_INJECTED_CONFIG_GLOBAL_NAME, {
    position,
    projectRootPath: fixture_reloadSession.projectRootPath,
    devhostSourceRootPath,
    chatEnabled: true,
    statusEnabled: false,
    minimapEnabled: false,
    editorEnabled: false,
    externalToolbarsEnabled: false,
  });
  const sessions: IChatSession[] = [...initialSessions];
  liveAgents = [];
  savedChatPanelPosition = null;
  const fetch: FetchFunction = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input), window.location.href);
    if (url.pathname === "/__devhost__/agents") return Response.json({ agents: liveAgents });
    if (url.pathname === "/__devhost__/chat/panel") {
      if (init?.method !== "PUT") return Response.json({ position: savedChatPanelPosition });
      savedChatPanelPosition = z.object({ position: z.unknown() }).parse(JSON.parse(String(init.body))).position;
      return new Response(null, { status: 204 });
    }
    const closing = sessions.findIndex((session) => url.pathname === `/__devhost__/chat/sessions/${session.id}/close`);
    if (closing !== -1 && init?.method === "POST") {
      const closed: IChatSession = { ...sessions[closing], status: "closed" };
      sessions.splice(closing, 1, closed);
      return Response.json(closed);
    }
    if (url.pathname === "/__devhost__/chat/sessions") {
      if (init?.method === "POST") {
        const session: IChatSession = { ...fixture_reloadSession, id: `new-conversation-${sessions.length}` };
        sessions.push(session);
        return Response.json(session);
      }
      return Response.json({ sessions });
    }
    return catalogFetch(input, init);
  };
  Reflect.set(globalThis, "fetch", fetch);
  Reflect.set(
    globalThis,
    "WebSocket",
    createMockWebSocket((connection) => {
      if (connection.url.pathname === "/__devhost__/ws/chat") {
        const session = sessions.find((candidate) => candidate.id === connection.url.searchParams.get("sessionId"));
        if (!session) throw new Error("The requested story chat session does not exist.");
        liveChatConnection = connection;
        connection.send({
          type: "snapshot",
          sessionId: session.id,
          session: session.id === fixture_reloadSession.id ? { ...session, status: liveChatStatus } : session,
          events: session.id === fixture_reloadSession.id ? liveChatEvents : [],
          pendingRequestIds: [],
        });
      } else connection.send({ services: [] });
    }),
  );
  return () => {
    liveChatConnection = null;
    restoreCatalog();
    Reflect.set(globalThis, "WebSocket", originalWebSocket);
    Reflect.set(globalThis, DEVTOOLS_INJECTED_CONFIG_GLOBAL_NAME, originalConfig);
  };
}

/** Serves chat on a page with Bun's development script, the hot reload marker that tests can add for real. */
export function installHotReloadPage(
  devhostSourceRootPath = "",
  sessions: readonly IChatSession[] = [fixture_reloadSession],
): VoidFunction {
  const restoreServer = installChatReloadServer([], devhostSourceRootPath, sessions);
  const script = document.createElement("script");
  script.setAttribute("data-bun-dev-server-script", "");
  document.head.append(script);
  return () => {
    script.remove();
    restoreServer();
  };
}

/** Serves one conversation per chat target, as a devhost that serves its own source checkout does. */
export function installChatTargetServer(): VoidFunction {
  const restoreCatalog = installPageChatCatalog();
  const catalogFetch = globalThis.fetch;
  const originalConfig: unknown = Reflect.get(globalThis, DEVTOOLS_INJECTED_CONFIG_GLOBAL_NAME);
  Reflect.set(globalThis, DEVTOOLS_INJECTED_CONFIG_GLOBAL_NAME, {
    projectRootPath: fixture_reloadSession.projectRootPath,
    devhostSourceRootPath: fixture_devhostSession.projectRootPath,
    chatEnabled: true,
    statusEnabled: false,
    minimapEnabled: false,
    editorEnabled: false,
    externalToolbarsEnabled: false,
  });
  const fetch: FetchFunction = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input), window.location.href);
    if (url.pathname === "/__devhost__/chat/sessions") {
      const target = url.searchParams.get("chatTarget");
      if (target !== "project" && target !== "devhost") return new Response("unknown chat target", { status: 400 });
      return Response.json({ sessions: [target === "devhost" ? fixture_devhostSession : fixture_reloadSession] });
    }
    return catalogFetch(input, init);
  };
  Reflect.set(globalThis, "fetch", fetch);
  return () => {
    restoreCatalog();
    Reflect.set(globalThis, DEVTOOLS_INJECTED_CONFIG_GLOBAL_NAME, originalConfig);
  };
}

/** The conversations the Chat Settings dialog offers, by their option labels. */
export async function readOfferedConversations(canvasElement: HTMLElement): Promise<string[]> {
  const canvas = within(canvasElement);
  await userEvent.click(canvas.getByRole("button", { name: "Chat Settings" }));
  const dialog = await canvas.findByRole("dialog", { name: "Chat Settings" });
  await waitFor(() => expect(dialog).toBeVisible());
  await userEvent.click(within(dialog).getByRole("combobox", { name: "Conversation" }));
  const listbox = await canvas.findByRole("listbox");
  await waitFor(() => expect(within(listbox).getAllByRole("option").length).toBeGreaterThan(1));
  const labels = within(listbox)
    .getAllByRole("option")
    .map((option) => option.textContent ?? "");
  // The first Escape closes the list, the second the dialog.
  await userEvent.keyboard("{Escape}");
  await waitFor(() => expect(canvas.queryByRole("listbox")).toBeNull());
  await userEvent.keyboard("{Escape}");
  return labels;
}

export function UserMessageScene(): JSX.Element {
  const [messages] = useState<ThreadMessageLike[]>([
    {
      id: "user-message",
      role: "user",
      metadata: { custom: {} },
      content: [
        {
          type: "text",
          text: 'Improve This Layout\n\nPage context:\n{"title":"Example Page","url":"https://app.localhost/","markers":[],"shapes":[]}\n\nDevhost workflow instructions:\nWork in a dedicated Git worktree.',
        },
      ],
    },
  ]);
  const runtime = useExternalStoreRuntime({ messages, convertMessage: (message) => message, onNew: async () => {} });
  return (
    <div className="h-100 bg-background text-foreground">
      <h2>User Message Preview</h2>
      <AssistantRuntimeProvider runtime={runtime}>
        <Thread autoFocus={false} emptyComposerPosition="bottom" components={{ UserText: ChatUserText }} />
      </AssistantRuntimeProvider>
    </div>
  );
}

export function ChatPreparationScene(): JSX.Element {
  const root = useRef<HTMLDivElement | null>(null);
  const [preparation] = useState(() => Promise.withResolvers<null>());
  const [isOpen, setIsOpen] = useState(true);
  const chat = useAgentChat({
    target: "project",
    pageURL: window.location.href,
    beforeSend: () => preparation.promise,
  });
  return (
    <DevtoolsTopLayer ref={root}>
      <PortalProvider container={root}>
        <button type="button" className="pointer-events-auto" onClick={() => preparation.resolve(null)}>
          Cancel capture
        </button>
        <AgentChatPanel chat={chat} isOpen={isOpen} onClose={() => setIsOpen(false)}>
          {null}
        </AgentChatPanel>
      </PortalProvider>
    </DevtoolsTopLayer>
  );
}

interface IChatRequestsFixtureProps {
  request: IChatPendingRequest;
  events?: readonly IChatEvent[];
  target?: "all" | "approval" | "questions" | "field";
  shouldFail?: boolean;
}
export function ChatRequestsFixture({
  request,
  events = [],
  target = "all",
  shouldFail = false,
}: IChatRequestsFixtureProps): ReactElement {
  const [result, setResult] = useState("");
  const [answer, setAnswer] = useState<IChatQuestionSelection>({ selected: [], other: "", isOther: false });
  const respond = (requestId: ChatRequestId, response: unknown): void => {
    if (shouldFail) throw new Error("The native request is no longer pending.");
    setResult(JSON.stringify({ requestId, result: response }));
  };
  const interrupt = (): void => setResult("Interrupted");
  const approval = readChatApproval(request);
  const questions = readChatQuestions(request);
  const question = questions?.questions[0];
  return (
    <DensityProvider density="compact" touchOnMobile>
      {/* The chat panel's surface, on which the app shows requests. */}
      <section className="pointer-events-auto flex max-w-md flex-col gap-2 bg-card p-2 text-card-foreground">
        {target === "approval" && approval ? (
          <ChatApprovalRequest
            request={request}
            approval={approval}
            events={events}
            respond={respond}
            interrupt={interrupt}
          />
        ) : target === "questions" && questions ? (
          <ChatQuestionRequest request={request} questions={questions} respond={respond} interrupt={interrupt} />
        ) : target === "field" && question ? (
          <ChatQuestionField question={question} value={answer} onChange={setAnswer} />
        ) : (
          <ApprovalRequests pendingRequests={[request]} events={events} respond={respond} interrupt={interrupt} />
        )}
        <output aria-label="Native response">{result || JSON.stringify(getChatQuestionAnswers(answer))}</output>
      </section>
    </DensityProvider>
  );
}

export function NativeQuestionsFixture(): ReactElement {
  return <ChatRequestsFixture request={fixture_codexQuestion} />;
}

export function PageChatScene(): JSX.Element {
  const rootReference = useRef<HTMLDivElement | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [count, setCount] = useState(0);
  return (
    <div>
      <button type="button" onClick={() => setCount(count + 1)}>
        Page counter: {count}
      </button>
      <button type="button" onClick={() => setIsOpen(true)}>
        Open chat
      </button>
      <DevtoolsTopLayer ref={rootReference}>
        <PageChat
          target="project"
          isOpen={isOpen}
          onOpenChange={setIsOpen}
          isSelectionEnabled
          rootReference={rootReference}
        />
      </DevtoolsTopLayer>
    </div>
  );
}

/** The page chat inside a devtools shadow root, as injected, beside host-page content it can annotate. */
// The DevTools Protocol addresses the top-level page, while a story renders in nested frames: offsets and scales
// a point in the story's viewport to the same point on that page.
function readTopLevelPoint(point: IAnnotationPoint): IAnnotationPoint {
  let x = point.x;
  let y = point.y;
  let frameWindow: Window = window;
  while (frameWindow.frameElement) {
    const frameBounds = frameWindow.frameElement.getBoundingClientRect();
    const scale = frameBounds.width / frameWindow.innerWidth;
    x = frameBounds.left + x * scale;
    y = frameBounds.top + y * scale;
    frameWindow = frameWindow.parent;
  }
  return { x, y };
}

type MouseEventPhase = "mousePressed" | "mouseMoved" | "mouseReleased";

async function sendMouseEvent(type: MouseEventPhase, point: IAnnotationPoint): Promise<void> {
  const { x, y } = readTopLevelPoint(point);
  await nativeUserEvent.mouse(type, { x, y });
}

/** Drags with the real mouse from `from` to `to`; `keys` are pressed while the button is still down. */
export async function dragWithMouse(from: IAnnotationPoint, to: IAnnotationPoint, keys?: string): Promise<void> {
  await sendMouseEvent("mouseMoved", from);
  await sendMouseEvent("mousePressed", from);
  await sendMouseEvent("mouseMoved", to);
  if (keys) await nativeUserEvent.press(keys.replace(/[{}]/g, ""));
  await sendMouseEvent("mouseReleased", to);
}

interface IShadowPageChatSceneProps {
  hasNativeLayers?: boolean;
  target?: ChatTarget;
}

export function ShadowPageChatScene({
  hasNativeLayers = false,
  target = "project",
}: IShadowPageChatSceneProps): JSX.Element {
  const rootReference = useRef<HTMLDivElement | null>(null);
  const dialogReference = useRef<HTMLDialogElement | null>(null);
  const [isOpen, setIsOpen] = useState(true);
  const [count, setCount] = useState(0);
  return (
    <div>
      <button type="button" onClick={() => setCount(count + 1)}>
        Page counter: {count}
      </button>
      {hasNativeLayers ? (
        <>
          <button type="button" onClick={() => dialogReference.current?.showModal()}>
            Open host modal
          </button>
          <dialog ref={dialogReference} aria-label="Host modal">
            <button type="button" onClick={() => setCount(count + 1)}>
              Modal counter: {count}
            </button>
            <button type="button" onClick={() => dialogReference.current?.close()}>
              Close host modal
            </button>
          </dialog>
        </>
      ) : null}
      {renderDevtoolsInStoryShadowRoot(
        <DevtoolsTopLayer ref={rootReference}>
          {hasNativeLayers ? (
            <DevtoolsToolbar
              collapsedIndicator={null}
              isMinimapVisible={false}
              position="bottom-right"
              stackName="native-layers"
            >
              <ToolbarPopover
                panelLabel="Native panel"
                panelWidth="sm"
                testId="NativePanel"
                triggerLabel="Native panel"
                triggerContent="Native panel"
              >
                <button type="button" onClick={() => setCount(count + 1)}>
                  Panel counter: {count}
                </button>
              </ToolbarPopover>
            </DevtoolsToolbar>
          ) : null}
          <PageChat
            target={target}
            isOpen={isOpen}
            onOpenChange={setIsOpen}
            isSelectionEnabled
            rootReference={rootReference}
          />
        </DevtoolsTopLayer>,
      )}
    </div>
  );
}

/** Serves a catalog whose Claude Code harness discovery found but cannot start. */
export function installUnavailableHarnessCatalog(): VoidFunction {
  const restoreCatalog = installPageChatCatalog();
  const catalogFetch = globalThis.fetch;
  const fetch: FetchFunction = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input), window.location.href);
    if (url.pathname === "/__devhost__/chat/harnesses")
      return Response.json({
        harnesses: [
          { id: "codex", label: "Codex", available: true, models: [] },
          { id: "claude-code", label: "Claude Code", available: false, models: [], error: "claude was not found" },
        ],
      });
    return catalogFetch(input, init);
  };
  Reflect.set(globalThis, "fetch", fetch);
  return restoreCatalog;
}

/** Refuses the first request for the agents, as a devhost that is restarting does, and answers the ones after it. */
export function installCatalogThatRecovers(): VoidFunction {
  const restoreCatalog = installPageChatCatalog();
  const catalogFetch = globalThis.fetch;
  let isRefusing = true;
  const fetch: FetchFunction = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input), window.location.href);
    if (isRefusing && url.pathname === "/__devhost__/chat/harnesses") {
      isRefusing = false;
      return new Response("devhost is restarting", { status: 503 });
    }
    return catalogFetch(input, init);
  };
  Reflect.set(globalThis, "fetch", fetch);
  return restoreCatalog;
}

export function installPageChatCatalog(): VoidFunction {
  const originalFetch = globalThis.fetch;
  const fetch: FetchFunction = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input), window.location.href);
    if (url.pathname === "/__devhost__/chat/harnesses")
      return Response.json({
        harnesses: [
          {
            id: "codex",
            label: "Codex",
            available: true,
            models: [
              {
                id: "codex-discovered",
                label: "Discovered Codex model",
                description: "From installed harness",
              },
            ],
          },
          {
            id: "claude-code",
            label: "Claude Code",
            available: true,
            models: [
              {
                id: "claude-discovered",
                label: "Discovered Claude model",
                description: "From installed harness",
              },
            ],
          },
        ],
      });
    if (url.pathname === "/__devhost__/chat/sessions") return Response.json({ sessions: [] });
    return originalFetch(input, init);
  };
  Reflect.set(globalThis, "fetch", fetch);
  return () => Reflect.set(globalThis, "fetch", originalFetch);
}
