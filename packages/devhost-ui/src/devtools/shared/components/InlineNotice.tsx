import { useCopy, type CopyStatus } from "@alexgorbatchev/shadcn";
import { useRef, type JSX, type ReactNode } from "react";
import { AlertCircleIcon, CheckIcon, CopyIcon, TriangleAlertIcon, XIcon, type LucideIcon } from "lucide-react";

import { Icon } from "../../../components/ui/Icon";

import { Alert, AlertAction, AlertDescription, AlertTitle } from "../../../components/ui/Alert";

type InlineNoticeTone = "default" | "danger";

interface ICopyControl {
  glyph: LucideIcon;
  label: string;
}

const COPY_CONTROLS: Readonly<Record<CopyStatus, ICopyControl>> = {
  idle: { glyph: CopyIcon, label: "Copy to clipboard" },
  copied: { glyph: CheckIcon, label: "Copied" },
  failed: { glyph: AlertCircleIcon, label: "Copy failed. Copy again" },
};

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
  const descriptionReference = useRef<HTMLDivElement | null>(null);
  const titleReference = useRef<HTMLDivElement | null>(null);
  const { copy, status: copyStatus } = useCopy();
  const copyControl = COPY_CONTROLS[copyStatus];

  const handleCopy = (): void => {
    const texts = [titleReference.current, descriptionReference.current].map((element) => element?.textContent?.trim());
    const payload = texts.filter(Boolean).join("\n\n");
    if (payload.length > 0) void copy(payload);
  };

  const showCopy = tone === "danger";
  const hasAction = action !== undefined || onDismiss !== undefined || showCopy;

  return (
    <Alert data-testid={testId} variant={tone === "danger" ? "destructive" : "default"}>
      {tone === "danger" ? <Icon glyph={TriangleAlertIcon} /> : null}
      {/* Stacks the message under its title so a long message wraps beneath the title instead of beside it. */}
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        {title !== undefined ? <AlertTitle ref={titleReference}>{title}</AlertTitle> : null}
        <AlertDescription ref={descriptionReference}>{children}</AlertDescription>
        {/* Outside the description, so that copying again copies the notice alone. */}
        {copyStatus === "failed" ? (
          <p className="m-0 text-xs font-normal" data-testid="InlineNotice--copy-error" role="status">
            Copy failed. Select the text to copy it.
          </p>
        ) : null}
      </div>
      {hasAction ? (
        <AlertAction>
          {action}
          {showCopy ? (
            <button
              className="relative touch-target grid size-control place-items-center rounded-sm text-current hover:bg-black/15"
              data-testid="InlineNotice--copy"
              title={copyControl.label}
              type="button"
              onClick={handleCopy}
            >
              <Icon glyph={copyControl.glyph} />
              <span className="sr-only">{copyControl.label}</span>
            </button>
          ) : null}
          {onDismiss !== undefined ? (
            // Inherits the notice color so the control stays legible on the solid danger strip.
            <button
              className="relative touch-target grid size-control place-items-center rounded-sm text-current hover:bg-black/15"
              data-testid="InlineNotice--dismiss"
              title="Dismiss"
              type="button"
              onClick={onDismiss}
            >
              <Icon glyph={XIcon} />
              <span className="sr-only">Dismiss</span>
            </button>
          ) : null}
        </AlertAction>
      ) : null}
    </Alert>
  );
}
