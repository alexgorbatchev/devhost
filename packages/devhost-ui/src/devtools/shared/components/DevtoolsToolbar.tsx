import { Button, IconText } from "@alexgorbatchev/shadcn";
import { useLayoutEffect, useRef, useState, type JSX, type ReactNode } from "react";

import { cn } from "../../../lib/utils";
import { createSafeStorage } from "../createSafeStorage";
import type { DevtoolsPosition } from "../devtoolsConfig";

interface IDevtoolsToolbarProps {
  children: ReactNode;
  collapsedIndicator: ReactNode;
  readout?: ReactNode;
  persistenceKey?: string;
  position: DevtoolsPosition;
  stackName: string;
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
  const { persistenceKey } = props;
  const [isCollapsed, setIsCollapsed] = useState(
    () => persistenceKey !== undefined && toolbarStorage.getItem(persistenceKey) === "true",
  );
  const toggleLabel: string = `${isCollapsed ? "Expand" : "Collapse"} devhost toolbar`;
  const edgeReference = useRef<HTMLButtonElement | null>(null);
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
  }, [onEdgeInsetChange, position]);

  return (
    <div
      className={cn(
        "group/toolbar pointer-events-auto fixed z-(--devhost-z-dock) flex max-h-[calc(100vh-var(--spacing)*4)] items-end gap-1",
        props.position === "top-right" ? "flex-col" : "flex-col-reverse",
        props.position === "top-right" ? "top-2" : "bottom-2",
        "[--toolbar-edge-gap:calc(var(--spacing)*2)]",
        "right-(--toolbar-edge-gap) max-w-[calc(100vw-var(--toolbar-edge-gap)-var(--spacing)*2)]",
      )}
      data-position={props.position}
      data-devhost-capture-exclude=""
      data-testid="DevtoolsToolbar"
    >
      {/* Each segment draws its divider in the gap before it, so the bar clips the divider of a segment that starts a row. */}
      <div
        aria-label="devhost"
        className="flex max-w-full shrink-0 flex-wrap items-stretch gap-x-px overflow-hidden rounded-md border border-edge bg-card text-sm text-card-foreground shadow-frame"
        data-testid="DevtoolsToolbar--bar"
        role="toolbar"
      >
        <Button
          ref={edgeReference}
          align="start"
          aria-expanded={!isCollapsed}
          aria-label={toggleLabel}
          data-testid="DevtoolsToolbar--collapse"
          render={
            <button className="min-h-control-lg max-w-full rounded-none px-1 font-normal focus-visible:-outline-offset-2! enabled:hover:bg-secondary" />
          }
          size="inline"
          title={`${toggleLabel} (${props.stackName})`}
          type="button"
          variant="plain"
          onClick={(): void => {
            const nextIsCollapsed = !isCollapsed;
            setIsCollapsed(nextIsCollapsed);
            if (persistenceKey !== undefined) toolbarStorage.setItem(persistenceKey, String(nextIsCollapsed));
          }}
        >
          <IconText
            gap="sm"
            truncate
            startEnhancer={
              <span
                aria-hidden="true"
                className="grid size-4 shrink-0 place-items-center rounded-sm bg-foreground text-[10px] font-bold tracking-tight text-background"
              >
                dh
              </span>
            }
          >
            {isCollapsed ? null : props.stackName}
          </IconText>
        </Button>
        {isCollapsed ? (
          <span
            className="flex items-center px-1 shadow-toolbar-divider"
            data-testid="DevtoolsToolbar--collapsed-indicator"
          >
            {props.collapsedIndicator}
          </span>
        ) : (
          props.children
        )}
      </div>
      {!isCollapsed && props.readout !== undefined ? (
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
