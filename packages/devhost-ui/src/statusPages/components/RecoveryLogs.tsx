import { useScrollViewport } from "@alexgorbatchev/shadcn";
import { useState, type ReactElement } from "react";
import { useFollowLatest } from "../../devtools/shared/hooks/useFollowLatest";

interface IRecoveryLogsProps {
  lines: string[];
}

/** The service's recent output. Inside a scroll area it opens at the newest line. */
export function RecoveryLogs({ lines }: IRecoveryLogsProps): ReactElement {
  const [content, setContent] = useState<HTMLPreElement | null>(null);
  useFollowLatest(useScrollViewport(), content);
  return (
    <pre ref={setContent} id="logs" data-testid="RecoveryLogs" className="pr-4 whitespace-pre-wrap wrap-anywhere">
      {lines.join("\n")}
    </pre>
  );
}
