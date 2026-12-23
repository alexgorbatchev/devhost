import { AssistantRuntimeProvider } from "@assistant-ui/react";
import { Button, ErrorAlert } from "@alexgorbatchev/shadcn";
import { ClaudeLogo } from "@alexgorbatchev/shadcn/assistant-ui/claude-logo";
import { OpenAILogo } from "@alexgorbatchev/shadcn/assistant-ui/open-ai-logo";
import { lazy, Suspense, useEffect, type JSX, type ReactNode, type Ref } from "react";
import { useStore } from "zustand";
import { cn } from "../../../../lib/utils";
import { formatChatSessionLabel } from "../formatChatSessionLabel";
import type { DevtoolsPosition } from "../../../shared/devtoolsConfig";
import type { IAgentChatController } from "../types";
import { ApprovalRequests } from "./ApprovalRequests";
import { ArrowLeftRightIcon, ChevronDownIcon, LoaderCircleIcon, Maximize2Icon, Minimize2Icon } from "lucide-react";
import { Icon } from "../../../../components/ui/Icon";
import { ChatDecisionPrompt } from "./ChatDecisionPrompt";
import { ChatDeliveryStatus } from "./ChatDeliveryStatus";
import { ChatSettings } from "./ChatSettings";
import { ChatUserText } from "./ChatUserText";
import { ChatComposerActions } from "./ChatComposerActions";
import { AgentChatContext } from "../AgentChatContext";
import { TabShareContext, type IChatTabShare } from "../TabShareContext";
import { AgentChatBody } from "../layouts/AgentChatBody";
import { useChatPanelPlacement } from "../hooks/useChatPanelPlacement";
import { useChatScrollPosition } from "../hooks/useChatScrollPosition";

const Thread = lazy(() =>
  import("@alexgorbatchev/shadcn/assistant-ui/native/thread").then((module) => ({ default: module.Thread })),
);
const CompactChat = lazy(() => import("./CompactChat").then((module) => ({ default: module.CompactChat })));

interface IAgentChatPanelProps {
  chat: IAgentChatController;
  composerInputRef?: Ref<HTMLTextAreaElement>;
  headerControls?: ReactNode;
  isOpen: boolean;
  onClose: () => void;
  onBusyChange?: (isBusy: boolean) => void;
  children: ReactNode;
  sharing?: IChatTabShare;
  /** Where the toolbar sits; the panel opens at the same edge and gap as toolbar popups. */
  toolbarPosition?: DevtoolsPosition;
  /** How far the toolbar reaches from that edge, null while no toolbar has reported it. */
  toolbarEdgeInset?: number | null;
  /** Whether the minimap strip takes the window's right edge. */
  isMinimapVisible?: boolean;
}

export function AgentChatPanel({
  chat,
  composerInputRef,
  headerControls,
  isOpen,
  onClose,
  onBusyChange,
  children,
  sharing,
  toolbarPosition = "bottom-right",
  toolbarEdgeInset = null,
  isMinimapVisible = false,
}: IAgentChatPanelProps): JSX.Element {
  const isExpanded = useStore(chat.settingsStore, (state) => state.chat.isExpanded);
  const side = useStore(chat.settingsStore, (state) => state.chat.side);
  const setIsExpanded = (expanded: boolean): void => {
    chat.settingsStore.getState().updateChat({ isExpanded: expanded });
  };
  const viewportProps = useChatScrollPosition({
    settingsStore: chat.settingsStore,
    isOpen: isOpen && isExpanded,
    isReady: chat.isHistoryReady && !chat.isCatalogLoading && !chat.isConnecting,
    sessionId: chat.session?.id,
  });
  const harness = chat.harnesses.find((candidate) => candidate.id === chat.selectedHarness);
  const isBusy =
    chat.isAwaitingReply ||
    chat.isPreparing ||
    chat.isConnecting ||
    chat.session?.status === "running" ||
    chat.session?.status === "requires_action";
  const activeHarness = chat.session?.harness ?? chat.selectedHarness;
  const sessionStatusText = chat.session
    ? `${chat.session.harness} · ${chat.session.status}${chat.isConnected ? "" : " · reconnecting"}`
    : null;
  // The header badge shows working and idle; only states it cannot express stay visible in the title.
  const isSessionStatusVisible = chat.session?.status === "error" || !chat.isConnected;
  const headerBadge = isBusy ? (
    <Icon glyph={LoaderCircleIcon} isSpinning />
  ) : activeHarness === "claude-code" ? (
    <ClaudeLogo />
  ) : (
    <OpenAILogo />
  );
  useEffect(() => {
    onBusyChange?.(isBusy);
    return () => onBusyChange?.(false);
  }, [isBusy, onBusyChange]);
  const placement = useChatPanelPlacement({ isOpen });
  const dockedStyle =
    toolbarEdgeInset === null ? undefined : { [toolbarPosition === "top-right" ? "top" : "bottom"]: toolbarEdgeInset };
  return (
    <aside
      ref={placement.panelReference}
      data-testid="AgentChatPanel"
      hidden={!isOpen}
      aria-label="Agent chat"
      data-devhost-capture-exclude=""
      style={placement.panelStyle ?? dockedStyle}
      className={cn(
        "pointer-events-auto fixed z-(--devhost-z-edge) my-1.5 flex flex-col overflow-hidden rounded-md border border-edge bg-card text-card-foreground shadow-frame",
        toolbarPosition === "top-right" ? "top-8.5" : "bottom-8.5",
        // Compact chat keeps room for its header, a notice and the composer: 260px, and 350px with touch controls.
        !isExpanded &&
          "h-[clamp(calc(var(--ag-control-h)*5+160px),calc((100dvh-136px)/3),360px)] max-h-[calc(100dvh-136px)]",
        isExpanded && placement.isMoved && "h-[calc(100dvh-136px)]",
        isExpanded &&
          !placement.isMoved &&
          (toolbarPosition === "top-right"
            ? "bottom-20 max-sm:bottom-auto max-sm:h-[65dvh]"
            : "top-20 max-sm:top-auto max-sm:h-[65dvh]"),
        // Chat ends where the toolbar ends: at the window's edge, or beside the minimap strip.
        isMinimapVisible
          ? "w-[min(448px,calc(100vw-var(--devhost-minimap-collapsed-width)-var(--spacing)*4))]"
          : "w-[min(448px,calc(100vw-var(--spacing)*4))]",
        side === "left" && "left-2",
        side === "right" &&
          (isMinimapVisible ? "right-[calc(var(--devhost-minimap-collapsed-width)+var(--spacing)*2)]" : "right-2"),
        !isOpen && "hidden",
      )}
    >
      <header
        ref={placement.headerReference}
        className={cn(
          "flex shrink-0 items-center gap-2 border-b border-border p-2",
          placement.canMove && "cursor-move touch-none select-none",
        )}
        onPointerDown={placement.onHeaderPointerDown}
      >
        {placement.canMove ? (
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="Move Chat Panel"
            title="Arrow keys move chat, Home returns it"
            onKeyDown={placement.onHandleKeyDown}
          >
            {headerBadge}
          </Button>
        ) : (
          <span className="inline-flex size-control-sm shrink-0 items-center justify-center">{headerBadge}</span>
        )}
        <h2 className="min-w-0 flex-1 truncate font-semibold" title={sessionStatusText ?? "Agent Chat"}>
          {chat.session && sessionStatusText ? (
            <span role="status">
              <span aria-hidden="true">{isSessionStatusVisible ? sessionStatusText : chat.session.harness}</span>
              <span className="sr-only">{sessionStatusText}</span>
            </span>
          ) : (
            "Agent Chat"
          )}
        </h2>
        {headerControls}
        <ChatSettings chat={chat} isBusy={isBusy} />
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={isExpanded ? "Compact Chat" : "Expand Chat"}
          title={isExpanded ? "Compact Chat" : "Expand Chat"}
          onClick={() => setIsExpanded(!isExpanded)}
        >
          <Icon glyph={isExpanded ? Minimize2Icon : Maximize2Icon} />
        </Button>
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={side === "right" ? "Move Chat To Left" : "Move Chat To Right"}
          title="Move Chat"
          onClick={() => {
            // A dragged panel returns to its dock first, so this button always moves it somewhere predictable.
            if (placement.isMoved) placement.resetPosition();
            else chat.settingsStore.getState().updateChat({ side: side === "right" ? "left" : "right" });
          }}
        >
          <Icon glyph={ArrowLeftRightIcon} />
        </Button>
        <Button size="icon-sm" variant="ghost" aria-label="Collapse Chat" title="Collapse Chat" onClick={onClose}>
          <Icon glyph={ChevronDownIcon} />
        </Button>
      </header>
      <section aria-label="Chat settings and page context" className="max-h-[45%] shrink-0 overflow-y-auto">
        {chat.isCatalogLoading ? (
          <p role="status" className="p-2">
            Discovering configured harnesses…
          </p>
        ) : null}
        <div className="flex flex-col gap-2 p-2 empty:hidden">
          {chat.catalogError ? (
            <ErrorAlert title="Could not load the harnesses" onRetry={() => void chat.refreshCatalog()}>
              {chat.catalogError}
            </ErrorAlert>
          ) : null}
          {chat.sendError ? <ErrorAlert title={chat.sendError} /> : null}
          {/* The header says only that the session failed; the server's reason says why. */}
          {chat.session?.status === "error" && chat.session.error ? <ErrorAlert title={chat.session.error} /> : null}
          {sharing?.error ? <ErrorAlert title={sharing.error} /> : null}
        </div>
        {harness?.error ? (
          <p role="status" className="p-2 text-muted-foreground">
            {harness.error}
          </p>
        ) : null}
        {chat.decision ? <ChatDecisionPrompt decision={chat.decision} onDecide={chat.decide} /> : null}
        {chat.joinedSession ? (
          <p role="status" className="p-2 text-muted-foreground">
            {`Sent to the running conversation ${formatChatSessionLabel(chat.joinedSession)}.`}
          </p>
        ) : null}
        <ChatDeliveryStatus state={chat.deliveryState} />
        {children}
      </section>
      <AssistantRuntimeProvider runtime={chat.runtime}>
        <AgentChatBody
          requests={
            <ApprovalRequests
              pendingRequests={chat.pendingRequests}
              events={chat.events}
              respond={chat.respond}
              interrupt={chat.interrupt}
            />
          }
        >
          <Suspense fallback={<p role="status">Loading conversation…</p>}>
            <TabShareContext value={sharing}>
              <AgentChatContext value={chat}>
                {isExpanded ? (
                  <Thread
                    viewportProps={viewportProps}
                    composerInputRef={composerInputRef}
                    autoFocus={false}
                    emptyComposerPosition="bottom"
                    components={{ Welcome: ChatWelcome, UserText: ChatUserText, ComposerActions: ChatComposerActions }}
                  />
                ) : (
                  <CompactChat
                    isBusy={isBusy}
                    isAwaitingAction={chat.session?.status === "requires_action"}
                    replyAfterMessageId={chat.replyAfterMessageId}
                    composerInputRef={composerInputRef}
                  />
                )}
              </AgentChatContext>
            </TabShareContext>
          </Suspense>
        </AgentChatBody>
      </AssistantRuntimeProvider>
    </aside>
  );
}

function ChatWelcome(): JSX.Element {
  return (
    <div className="p-4 text-muted-foreground">
      <p>Chat with your configured coding agent.</p>
      <p>Select page elements or draw annotations to include context. Share Tab optionally adds a snapshot.</p>
    </div>
  );
}
