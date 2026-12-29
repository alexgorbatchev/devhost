import { Button, IconText, useMediaQuery } from "@alexgorbatchev/shadcn";
import { useId, useLayoutEffect, useRef, useState, type JSX, type ReactNode, type ToggleEvent } from "react";

import { cn } from "../../../lib/utils";
import { createSafeStorage } from "../createSafeStorage";
import type { DevtoolsPosition } from "../devtoolsConfig";
import { MobileToolbarContext } from "../mobileToolbarContext";

interface IDevtoolsToolbarProps {
  children?: ReactNode;
  actions?: ReactNode;
  agents?: ReactNode;
  collapsedIndicator: ReactNode;
  inspectors?: ReactNode;
  logs?: ReactNode;
  readout?: ReactNode;
  isOverlayOpen?: boolean;
  persistenceKey?: string;
  position: DevtoolsPosition;
  repositoryName?: string;
  resources?: ReactNode;
  services?: ReactNode;
  stackName: string;
  worktrees?: ReactNode;
  /** Reports how far the toolbar's segments reach from their viewport edge, where toolbar popups start. */
  onEdgeInsetChange?: (inset: number) => void;
}

const toolbarStorage = createSafeStorage(() => window.localStorage);

/**
 * The single devtools toolbar anchored to the configured corner. Feature segments render as children; toolbar
 * popovers read `data-position` to open above (bottom-right) or below (top-right) their trigger, and keep the
 * `--toolbar-edge-gap` that separates the toolbar from the right viewport edge.
 */
export function DevtoolsToolbar(props: IDevtoolsToolbarProps): JSX.Element {
  const { isOverlayOpen, persistenceKey } = props;
  const isNarrow = useMediaQuery("(width < 48rem)");
  const controlsId = useId();
  const controlsReference = useRef<HTMLDivElement | null>(null);
  const [areControlsOpen, setAreControlsOpen] = useState(false);
  const [isCollapsed, setIsCollapsed] = useState(
    () => persistenceKey !== undefined && toolbarStorage.getItem(persistenceKey) === "true",
  );
  const badgeName = isNarrow ? (props.repositoryName ?? props.stackName) : props.stackName;
  const isTop = props.position === "top-right";
  const toggleLabel: string = `${isCollapsed ? "Expand" : "Collapse"} devhost toolbar`;
  const edgeReference = useRef<HTMLButtonElement | null>(null);
  useLayoutEffect(() => {
    if (isNarrow && isOverlayOpen === true) controlsReference.current?.hidePopover();
  }, [isNarrow, isOverlayOpen]);
  const { onEdgeInsetChange, position } = props;
  useLayoutEffect(() => {
    const edge = edgeReference.current;
    if (edge === null || onEdgeInsetChange === undefined) return;
    const report = (): void => {
      const { top, bottom } = edge.getBoundingClientRect();
      onEdgeInsetChange(position === "top-right" ? bottom : document.documentElement.clientHeight - top);
    };
    report();
    // Segments can wrap onto a second row, and a resize moves the bottom edge without resizing the toolbar.
    const resizes = new ResizeObserver(report);
    if (edge.parentElement !== null) resizes.observe(edge.parentElement);
    window.addEventListener("resize", report);
    return () => {
      resizes.disconnect();
      window.removeEventListener("resize", report);
    };
  }, [isNarrow, onEdgeInsetChange, position]);

  const segments = {
    worktrees: props.worktrees,
    services: props.services,
    resources: props.resources,
    logs: props.logs,
    tools: props.children,
    actions: props.actions,
    agents: props.agents,
    inspectors: props.inspectors,
  };

  return (
    <div
      className={cn(
        "group/toolbar pointer-events-auto fixed z-(--devhost-z-dock) flex max-h-[calc(100vh-var(--spacing)*4)] items-end gap-1",
        isTop ? "flex-col top-(--toolbar-block-gap)" : "flex-col-reverse bottom-(--toolbar-block-gap)",
        "right-(--toolbar-right-gap) max-w-[calc(100vw-var(--toolbar-right-gap)-var(--toolbar-left-gap))]",
        "[--toolbar-left-gap:max(var(--toolbar-edge-gap),env(safe-area-inset-left))] [--toolbar-right-gap:max(var(--toolbar-edge-gap),env(safe-area-inset-right))]",
        isTop
          ? "[--toolbar-block-gap:max(var(--toolbar-edge-gap),env(safe-area-inset-top))]"
          : "[--toolbar-block-gap:max(var(--toolbar-edge-gap),env(safe-area-inset-bottom))]",
        isNarrow ? "[--toolbar-edge-gap:0px]" : "[--toolbar-edge-gap:calc(var(--spacing)*2)]",
      )}
      data-position={props.position}
      data-toolbar-layout={isNarrow ? "mobile" : undefined}
      data-devhost-capture-exclude=""
      data-testid="DevtoolsToolbar"
    >
      {/* Each segment draws its divider in the gap before it, so the bar clips the divider of a segment that starts a row. */}
      <div
        aria-label="devhost"
        className={cn(
          "flex max-w-full shrink-0 flex-wrap items-stretch gap-x-px text-sm text-card-foreground",
          isNarrow ? "devhost-mobile-toolbar" : "overflow-hidden rounded-md border border-edge bg-card shadow-frame",
        )}
        data-testid="DevtoolsToolbar--bar"
        role="toolbar"
      >
        <Button
          ref={edgeReference}
          align="start"
          aria-expanded={isNarrow ? areControlsOpen : !isCollapsed}
          aria-label={isNarrow ? `Devhost controls for ${badgeName}` : toggleLabel}
          data-testid="DevtoolsToolbar--collapse"
          popoverTarget={isNarrow ? controlsId : undefined}
          render={
            <button
              className={cn(
                "max-w-full rounded-none font-normal focus-visible:-outline-offset-2!",
                isNarrow ? "devhost-mobile-badge" : "min-h-control-lg px-1 enabled:hover:bg-secondary",
              )}
            />
          }
          size="inline"
          title={isNarrow ? badgeName : `${toggleLabel} (${badgeName})`}
          type="button"
          variant="plain"
          onClick={(): void => {
            if (isNarrow) return;
            const nextIsCollapsed = !isCollapsed;
            setIsCollapsed(nextIsCollapsed);
            if (persistenceKey !== undefined) toolbarStorage.setItem(persistenceKey, String(nextIsCollapsed));
          }}
        >
          <IconText
            align={isNarrow ? "center" : undefined}
            gap="sm"
            truncate
            startEnhancer={
              <span
                aria-hidden="true"
                className={cn(
                  "grid shrink-0 place-items-center rounded-sm bg-foreground font-bold tracking-tight text-background",
                  isNarrow ? "size-3.5 text-[9px]" : "size-4 text-[10px]",
                )}
              >
                dh
              </span>
            }
          >
            {isNarrow || !isCollapsed ? badgeName : null}
          </IconText>
        </Button>
        {isCollapsed && !isNarrow ? (
          <span
            className="flex items-center px-1 shadow-toolbar-divider"
            data-testid="DevtoolsToolbar--collapsed-indicator"
          >
            {props.collapsedIndicator}
          </span>
        ) : (
          <div
            ref={controlsReference}
            aria-label={isNarrow ? "Devhost controls" : undefined}
            className={
              isNarrow
                ? "devhost-mobile-controls devhost-fade fixed inset-auto right-(--toolbar-right-gap) m-0 max-h-[60dvh] max-w-[calc(100vw-var(--toolbar-right-gap)-var(--toolbar-left-gap))] overflow-auto border border-edge bg-card text-card-foreground shadow-frame"
                : "contents"
            }
            data-testid={isNarrow ? "DevtoolsToolbar--controls" : undefined}
            id={isNarrow ? controlsId : undefined}
            popover={isNarrow ? "auto" : undefined}
            role={isNarrow ? "region" : undefined}
            onToggle={(event: ToggleEvent<HTMLDivElement>): void => {
              if (event.target === event.currentTarget) setAreControlsOpen(event.newState === "open");
            }}
          >
            <MobileToolbarContext value={isNarrow}>
              {isNarrow ? (
                <>
                  <div className="devhost-mobile-worktrees">{segments.worktrees}</div>
                  <div className="devhost-mobile-services">{segments.services}</div>
                  <div className="devhost-mobile-resources">{segments.resources}</div>
                  <div className="devhost-mobile-tools">
                    {segments.logs}
                    {segments.tools}
                    {segments.agents}
                    {segments.inspectors}
                  </div>
                  <div className="devhost-mobile-actions">{segments.actions}</div>
                </>
              ) : (
                <>
                  {segments.services}
                  {segments.worktrees}
                  {segments.logs}
                  {segments.resources}
                  {segments.tools}
                  {segments.inspectors}
                  {segments.agents}
                  {segments.actions}
                </>
              )}
              {isNarrow && props.readout !== undefined ? (
                <div className="border-t border-border" data-testid="DevtoolsToolbar--readout">
                  {props.readout}
                </div>
              ) : null}
            </MobileToolbarContext>
          </div>
        )}
      </div>
      {!isNarrow && !isCollapsed && props.readout !== undefined ? (
        <div
          className="flex max-h-[calc(100vh-var(--spacing)*12)] min-h-0 w-96 max-w-full flex-col gap-1 overflow-auto rounded-md"
          data-testid="DevtoolsToolbar--readout"
        >
          {props.readout}
        </div>
      ) : null}
    </div>
  );
}
