import {
  Alert,
  AlertAction,
  AlertActions,
  AlertDescription,
  AlertTitle,
  Button,
  CopyButton,
} from "@alexgorbatchev/shadcn";
import { useRef, useState, type JSX, type ReactNode } from "react";
import { TriangleAlertIcon, XIcon } from "lucide-react";

import { Icon } from "../../../components/ui/Icon";

type InlineNoticeTone = "default" | "danger";

interface IInlineNoticeProps {
  action?: ReactNode;
  children: ReactNode;
  onDismiss?: () => void;
  testId?: string;
  title?: ReactNode;
  tone?: InlineNoticeTone;
}

export function InlineNotice({
  action,
  children,
  onDismiss,
  testId,
  title,
  tone = "default",
}: IInlineNoticeProps): JSX.Element {
  const descriptionReference = useRef<HTMLSpanElement | null>(null);
  const titleReference = useRef<HTMLDivElement | null>(null);
  const [hasCopyError, setHasCopyError] = useState(false);
  const isDanger = tone === "danger";
  const hasCornerControls = onDismiss !== undefined || isDanger;

  return (
    <Alert data-testid={testId} data-devhost-notice={tone} variant={isDanger ? "destructive" : "default"}>
      {isDanger ? <Icon glyph={TriangleAlertIcon} /> : null}
      {title !== undefined ? (
        <AlertTitle ref={titleReference} data-testid="InlineNotice--title">
          {title}
        </AlertTitle>
      ) : null}
      <AlertDescription data-testid="InlineNotice--description">
        <span ref={descriptionReference}>{children}</span>
        {hasCopyError ? (
          <p className="m-0 text-xs font-normal" data-testid="InlineNotice--copy-error" role="status">
            Copy failed. Select the text to copy it.
          </p>
        ) : null}
      </AlertDescription>
      {hasCornerControls ? (
        <AlertAction>
          {isDanger ? (
            <CopyButton
              data-testid="InlineNotice--copy"
              label="Copy to clipboard"
              failedLabel="Copy failed. Copy again"
              variant="ghost"
              size="icon-sm"
              value={() =>
                [titleReference.current, descriptionReference.current]
                  .map((element) => element?.textContent?.trim())
                  .filter(Boolean)
                  .join("\n\n")
              }
              onCopy={(isCopied) => setHasCopyError(!isCopied)}
            />
          ) : null}
          {onDismiss !== undefined ? (
            <Button
              aria-label="Dismiss"
              data-testid="InlineNotice--dismiss"
              title="Dismiss"
              size="icon-sm"
              variant="ghost"
              onClick={onDismiss}
            >
              <Icon glyph={XIcon} />
            </Button>
          ) : null}
        </AlertAction>
      ) : null}
      {action !== undefined ? <AlertActions>{action}</AlertActions> : null}
    </Alert>
  );
}
