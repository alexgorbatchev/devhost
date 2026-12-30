import { Button, PortalProvider } from "@alexgorbatchev/shadcn";
import { useId, useRef, useState, type JSX, type ReactNode, type Ref, type ToggleEvent } from "react";

import { cn } from "../../../lib/utils";

type ToolbarPopoverTriggerAppearance = "badge" | "segment";
type ToolbarPopoverTriggerTone = "alert" | "default";
type ToolbarPopoverWidth = "lg" | "md" | "sm";

interface IToolbarPopoverProps {
  bodyClassName?: string;
  children: ReactNode;
  footer?: ReactNode;
  headerEndEnhancer?: ReactNode;
  headerStartEnhancer?: ReactNode;
  notice?: ReactNode;
  onOpenChange?: (isOpen: boolean) => void;
  panelLabel: string;
  panelWidth: ToolbarPopoverWidth;
  testId: string;
  title?: string;
  triggerAppearance?: ToolbarPopoverTriggerAppearance;
  triggerContent: ReactNode;
  triggerLabel: string;
  /** The trigger button, for a toolbar segment that measures how much room the trigger takes. */
  triggerReference?: Ref<HTMLButtonElement>;
  triggerTone?: ToolbarPopoverTriggerTone;
}

const panelWidthClassNames: Record<ToolbarPopoverWidth, string> = {
  lg: "w-110",
  md: "w-90",
  sm: "w-75",
};

/**
 * A toolbar trigger plus its panel, built on the native Popover API: the panel lives in the top layer (above any
 * host-page stacking), light-dismisses on outside click or Escape, and only one toolbar panel is open at a time.
 * CSS anchor positioning attaches the panel to its implicit anchor (the invoking button): above it for a
 * bottom-right toolbar, below it for a top-right toolbar, flipping inline near the viewport edge.
 */
export function ToolbarPopover({
  bodyClassName,
  children,
  footer,
  headerEndEnhancer,
  headerStartEnhancer,
  notice,
  onOpenChange,
  panelLabel,
  panelWidth,
  testId,
  title,
  triggerAppearance = "segment",
  triggerContent,
  triggerLabel,
  triggerReference,
  triggerTone = "default",
}: IToolbarPopoverProps): JSX.Element {
  const panelId: string = useId();
  const [isOpen, setIsOpen] = useState<boolean>(false);
  // Library popups opened from the panel, such as a select list, render inside it: a click there is inside the
  // native popover, so it does not light-dismiss the panel.
  const portalReference = useRef<HTMLDivElement | null>(null);

  return (
    <span className="contents" data-testid="ToolbarPopover">
      <Button
        ref={triggerReference}
        align="start"
        aria-expanded={isOpen}
        aria-label={triggerLabel}
        data-devhost-toolbar-trigger=""
        data-devhost-instance-testid={testId}
        data-testid="ToolbarPopover--trigger"
        popoverTarget={panelId}
        render={
          <button
            className={cn(
              "max-w-full gap-1.5 font-normal",
              triggerAppearance === "segment"
                ? "min-h-control-lg rounded-none px-2 shadow-toolbar-divider focus-visible:-outline-offset-2! enabled:hover:bg-secondary aria-expanded:bg-accent aria-expanded:shadow-[-1px_0_0_var(--border),inset_0_-2px_0_var(--primary)] group-data-[position=top-right]/toolbar:aria-expanded:shadow-[-1px_0_0_var(--border),inset_0_2px_0_var(--primary)]"
                : "enabled:hover:brightness-110 aria-expanded:ring-2 aria-expanded:ring-primary aria-expanded:ring-offset-1 aria-expanded:ring-offset-card",
              triggerTone === "alert" && "font-semibold",
            )}
          />
        }
        size="inline"
        title={title}
        type="button"
        variant="plain"
      >
        {triggerContent}
      </Button>
      <section
        aria-label={panelLabel}
        className={cn(
          "devhost-fade inset-auto my-1.5 mr-(--toolbar-edge-gap) ml-0 flex max-h-[min(60vh,520px)] max-w-[calc(100vw-var(--toolbar-edge-gap)-var(--spacing)*2)] flex-col overflow-hidden p-0",
          "rounded-md border border-edge bg-card text-card-foreground shadow-frame",
          "[position-anchor:auto] [position-area:top_span-right] [position-try-fallbacks:flip-inline]",
          "group-data-[position=top-right]/toolbar:[position-area:bottom_span-right]",
          "group-data-[toolbar-layout=mobile]/toolbar:[position-try-fallbacks:flip-inline,flip-block,flip-inline_flip-block]",
          panelWidthClassNames[panelWidth],
        )}
        data-devhost-instance-testid={testId}
        data-testid="ToolbarPopover--panel"
        id={panelId}
        popover="auto"
        onToggle={(event: ToggleEvent<HTMLElement>): void => {
          if (event.target !== event.currentTarget) return;
          setIsOpen(event.newState === "open");
          onOpenChange?.(event.newState === "open");
        }}
      >
        <PortalProvider container={portalReference}>
          <header
            className={cn(
              "flex min-h-8 shrink-0 items-center gap-1.5 border-b border-border bg-secondary py-1",
              headerStartEnhancer !== undefined ? "pr-2.5 pl-1.5" : "px-2.5",
            )}
          >
            {headerStartEnhancer}
            <span
              className={cn(
                "min-w-0 flex-1 text-lg font-bold text-foreground",
                triggerAppearance === "badge" ? "wrap-anywhere" : "truncate",
              )}
            >
              {panelLabel}
            </span>
            {headerEndEnhancer}
          </header>
          {notice}
          <div className={cn("min-h-0 overflow-auto", bodyClassName)}>{children}</div>
          {footer !== undefined ? (
            <div className="shrink-0 border-t border-border bg-card" data-testid="ToolbarPopover--footer">
              {footer}
            </div>
          ) : null}
        </PortalProvider>
        <div ref={portalReference} />
      </section>
    </span>
  );
}
