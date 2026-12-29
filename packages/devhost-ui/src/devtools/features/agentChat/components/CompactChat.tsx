import { InputGroup, InputGroupAddon, InputGroupTextarea } from "@alexgorbatchev/shadcn";
import {
  ComposerAddAttachment,
  ComposerAttachments,
} from "@alexgorbatchev/shadcn/assistant-ui/native/attachment-preview";
import { MarkdownText } from "@alexgorbatchev/shadcn/assistant-ui/markdown-text";
import { TooltipIconButton } from "@alexgorbatchev/shadcn/assistant-ui/tooltip-icon-button";
import { Reasoning } from "@alexgorbatchev/shadcn/assistant-ui/native/reasoning";
import { ToolFallback } from "@alexgorbatchev/shadcn/assistant-ui/native/tool-fallback-root";
import {
  ToolGroupContent,
  ToolGroupRoot,
  ToolGroupTrigger,
} from "@alexgorbatchev/shadcn/assistant-ui/native/tool-group";
import {
  AuiIf,
  ComposerPrimitive,
  MessageByIndexProvider,
  MessagePrimitive,
  ThreadPrimitive,
  useAuiState,
} from "@assistant-ui/react";
import { ArrowUpIcon, LoaderCircleIcon, SquareIcon } from "lucide-react";
import type { JSX, Ref } from "react";
import { Icon } from "../../../../components/ui/Icon";
import { ChatComposerActions } from "./ChatComposerActions";

interface ICompactChatProps {
  isBusy: boolean;
  isAwaitingAction: boolean;
  replyAfterMessageId?: string;
  composerInputRef?: Ref<HTMLTextAreaElement>;
}

export function CompactChat({
  isBusy,
  isAwaitingAction,
  replyAfterMessageId,
  composerInputRef,
}: ICompactChatProps): JSX.Element {
  const messages = useAuiState((state) => state.thread.messages);
  const lastUser = messages.findLastIndex((message) => message.role === "user");
  const localBoundary = messages.findIndex((message) => message.id === replyAfterMessageId);
  const boundary = Math.max(lastUser, localBoundary);
  const turnId = messages.at(-1)?.metadata.custom.turnId;
  const activity = messages.flatMap((message, index) => {
    if (message.role !== "assistant" || index <= boundary) return [];
    const inLatestTurn = turnId
      ? message.metadata.custom.turnId === turnId
      : boundary >= 0 || index === messages.length - 1;
    const hasActivity = message.content.some(
      (part) => part.type === "tool-call" || ((part.type === "text" || part.type === "reasoning") && part.text.trim()),
    );
    return inLatestTurn && hasActivity ? [{ id: message.id, index }] : [];
  });
  return (
    <ThreadPrimitive.Root data-testid="CompactChat" asChild>
      <div className="flex h-full min-h-0 flex-col gap-2 p-2">
        <ThreadPrimitive.Viewport
          role="region"
          aria-label="Latest agent response"
          render={<div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-auto" />}
        >
          {isBusy && (
            <p role="status" className="flex items-center gap-2 text-muted-foreground">
              <Icon glyph={LoaderCircleIcon} isSpinning />
              {isAwaitingAction ? "Waiting for your response…" : "Working…"}
            </p>
          )}
          {activity.map(({ id, index }) => (
            <MessageByIndexProvider key={id} index={index}>
              <MessagePrimitive.Root render={<article className="min-w-0 shrink-0 wrap-break-word" />}>
                <MessagePrimitive.GroupedParts
                  groupBy={(part) => {
                    if (part.type === "tool-call") return ["group-tool"];
                    if (part.type === "reasoning") return ["group-reasoning"];
                    return [];
                  }}
                >
                  {({ part, children }) => {
                    switch (part.type) {
                      case "group-tool":
                        return (
                          <ToolGroupRoot variant="ghost">
                            <ToolGroupTrigger count={part.indices.length} active={part.status.type === "running"} />
                            <ToolGroupContent>{children}</ToolGroupContent>
                          </ToolGroupRoot>
                        );
                      case "tool-call":
                        return part.toolUI ?? <ToolFallback {...part} />;
                      case "group-reasoning": {
                        const running = part.status.type === "running";
                        return (
                          <Reasoning.Root streaming={running}>
                            <Reasoning.Trigger active={running} />
                            <Reasoning.Content aria-busy={running}>
                              <Reasoning.Text>{children}</Reasoning.Text>
                            </Reasoning.Content>
                          </Reasoning.Root>
                        );
                      }
                      case "reasoning":
                        return <Reasoning {...part} />;
                      case "text":
                        return <MarkdownText />;
                      default:
                        return null;
                    }
                  }}
                </MessagePrimitive.GroupedParts>
              </MessagePrimitive.Root>
            </MessageByIndexProvider>
          ))}
          {!isBusy && activity.length === 0 && (
            <p className="text-sm text-muted-foreground">Chat with your configured coding agent.</p>
          )}
        </ThreadPrimitive.Viewport>
        <ComposerPrimitive.Root render={<form className="shrink-0" />}>
          <ComposerPrimitive.AttachmentDropzone asChild>
            <InputGroup aria-label="Message composer">
              <ComposerAttachments />
              <ComposerPrimitive.Input
                ref={composerInputRef}
                rows={1}
                autoFocus={false}
                enterKeyHint="send"
                aria-label="Message input"
                placeholder="Send a message…"
                asChild
              >
                <InputGroupTextarea data-compact-chat-input="" startHeight="line" />
              </ComposerPrimitive.Input>
              <InputGroupAddon align="block-end" data-compact-chat-actions="">
                <ComposerAddAttachment />
                <div className="ml-auto flex items-center gap-control-gap">
                  <ChatComposerActions />
                  <AuiIf condition={(state) => !state.composer.canCancel}>
                    <ComposerPrimitive.Send asChild>
                      <TooltipIconButton tooltip="Send Message" side="bottom" variant="default">
                        <Icon glyph={ArrowUpIcon} />
                      </TooltipIconButton>
                    </ComposerPrimitive.Send>
                  </AuiIf>
                  <AuiIf condition={(state) => state.composer.canCancel}>
                    <ComposerPrimitive.Cancel asChild>
                      <TooltipIconButton tooltip="Stop Generating" side="top" variant="default">
                        <SquareIcon aria-hidden="true" fill="currentColor" viewBox="-4 -4 32 32" />
                      </TooltipIconButton>
                    </ComposerPrimitive.Cancel>
                  </AuiIf>
                </div>
              </InputGroupAddon>
            </InputGroup>
          </ComposerPrimitive.AttachmentDropzone>
        </ComposerPrimitive.Root>
      </div>
    </ThreadPrimitive.Root>
  );
}
