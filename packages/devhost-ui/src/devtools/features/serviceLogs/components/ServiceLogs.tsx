import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
  DialogTrigger,
  PortalProvider,
  Button,
  IconText,
} from "@alexgorbatchev/shadcn";
import { TerminalIcon, XIcon } from "lucide-react";
import { useContext, useState, type JSX, type RefObject } from "react";

import { Icon } from "../../../../components/ui/Icon";
import { cn } from "../../../../lib/utils";
import { ToolbarSegment } from "../../../shared/components/ToolbarSegment";
import { useFollowLatest } from "../../../shared/hooks/useFollowLatest";
import { MobileToolbarContext } from "../../../shared/mobileToolbarContext";
import type { ServiceLogEntry } from "../../../shared/types";
import { parseAnsiLogLine } from "../parseAnsiLogLine";
import { LogAnsiFragment } from "./LogAnsiFragment";

interface IServiceLogsProps {
  entries: ServiceLogEntry[];
  isOpen: boolean;
  portalContainer: RefObject<HTMLDivElement | null>;
  onOpenChange: (isOpen: boolean) => void;
}

export function ServiceLogs({ entries, isOpen, portalContainer, onOpenChange }: IServiceLogsProps): JSX.Element {
  const isMobile = useContext(MobileToolbarContext);
  const [viewport, setViewport] = useState<HTMLDivElement | null>(null);
  const [content, setContent] = useState<HTMLOListElement | null>(null);
  useFollowLatest(viewport, content);

  return (
    <ToolbarSegment ariaLabel="Service logs" testId="ServiceLogs">
      <PortalProvider container={portalContainer}>
        <Dialog open={isOpen} onOpenChange={onOpenChange}>
          <DialogTrigger
            render={
              <Button variant="secondary" aria-label="Logs" title="Logs" size="icon">
                {isMobile ? (
                  <span className="flex">
                    <IconText startEnhancer={<Icon glyph={TerminalIcon} />} gap="sm">
                      Logs
                    </IconText>
                  </span>
                ) : (
                  <Icon glyph={TerminalIcon} />
                )}
              </Button>
            }
          />
          <DialogContent size="fullscreen" showCloseButton={false} data-devhost-capture-exclude="">
            <header className="flex shrink-0 items-center justify-between gap-1">
              <DialogTitle render={<h2 className="font-semibold" />}>Service logs</DialogTitle>
              <DialogClose
                render={
                  <Button size="lg" variant="secondary">
                    <IconText startEnhancer={<Icon glyph={XIcon} />} gap="sm">
                      Close
                    </IconText>
                  </Button>
                }
              />
            </header>
            <div
              ref={setViewport}
              aria-label="Log output"
              className="min-h-0 flex-1 overflow-auto rounded-sm border border-edge bg-background font-mono text-sm text-foreground"
              role="region"
              tabIndex={0}
            >
              {entries.length === 0 ? (
                <p className="m-0 p-2 text-muted-foreground">No logs yet.</p>
              ) : (
                <ol ref={setContent} className="m-0 list-none p-0">
                  {entries.map((entry) => {
                    const servicePrefix = `[${entry.serviceName}] `;
                    const line = entry.line.startsWith(servicePrefix)
                      ? entry.line.slice(servicePrefix.length)
                      : entry.line;
                    const fragments = parseAnsiLogLine(line);
                    return (
                      <li
                        key={entry.id}
                        className={cn(
                          "grid grid-cols-[minmax(0,clamp(3.5rem,16vw,8rem))_minmax(0,1fr)] gap-3 border-l-2 border-transparent px-2 py-0.5",
                          entry.stream === "stderr" && "border-l-destructive bg-destructive-soft text-destructive",
                        )}
                      >
                        <span className="truncate text-muted-foreground" title={entry.serviceName}>
                          {entry.serviceName}
                        </span>
                        <span className="min-w-0 whitespace-pre-wrap wrap-anywhere">
                          {entry.stream === "stderr" ? <span className="sr-only">stderr: </span> : null}
                          {fragments.map((fragment, index) => (
                            <LogAnsiFragment key={index} fragment={fragment} />
                          ))}
                        </span>
                      </li>
                    );
                  })}
                </ol>
              )}
            </div>
          </DialogContent>
        </Dialog>
      </PortalProvider>
    </ToolbarSegment>
  );
}
