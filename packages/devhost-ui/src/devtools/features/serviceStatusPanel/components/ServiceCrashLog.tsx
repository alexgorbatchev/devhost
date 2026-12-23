import Anser from "anser";
import { useState, type JSX } from "react";

import { cn } from "../../../../lib/utils";
import { useFollowLatest } from "../../../shared/hooks/useFollowLatest";
import type { ServiceLogEntry } from "../../../shared/types";

interface IServiceCrashLogProps {
  serviceName: string;
  entries: ServiceLogEntry[];
}

/** An exited service's retained output, opened at its newest line. */
export function ServiceCrashLog({ serviceName, entries }: IServiceCrashLogProps): JSX.Element {
  const [viewport, setViewport] = useState<HTMLDivElement | null>(null);
  const [content, setContent] = useState<HTMLOListElement | null>(null);
  useFollowLatest(viewport, content);
  return (
    <div data-testid="ServiceCrashLog" className="min-h-0 flex-1 rounded-sm border bg-card p-2">
      {/* A whole number of lines, so neither edge cuts one at rest. */}
      <div
        ref={setViewport}
        aria-label={`${serviceName} logs`}
        role="region"
        tabIndex={0}
        className="max-h-[round(down,100%,1lh)] overflow-auto"
      >
        {entries.length === 0 ? (
          <p className="m-0 text-muted-foreground">No retained logs for this service.</p>
        ) : (
          <ol ref={setContent} className="m-0 list-none p-0">
            {entries.map((entry) => (
              <li
                key={entry.id}
                className={cn("whitespace-pre-wrap break-words", entry.stream === "stderr" && "text-destructive")}
              >
                <span className="sr-only">{entry.stream}: </span>
                {Anser.ansiToText(entry.line)}
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}
