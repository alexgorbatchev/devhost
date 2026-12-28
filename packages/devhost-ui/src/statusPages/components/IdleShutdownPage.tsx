import { Button } from "@alexgorbatchev/shadcn";
import { type ReactElement, useEffect, useRef, useState } from "react";
import type { IRecoveryClient, StatusPageData } from "../types";
import { StatusFrame } from "./StatusFrame";

interface IIdleShutdownPageProps {
  idle: NonNullable<StatusPageData["idle"]>;
  title: string;
  client: IRecoveryClient;
}

const clock = new Intl.DateTimeFormat(undefined, {
  hour: "numeric",
  minute: "2-digit",
  second: "2-digit",
  timeZoneName: "short",
});
const calendar = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

function describeTimeout(millis: number): string {
  const seconds = Math.floor(millis / 1000);
  if (seconds === 0) return "less than a second";
  const parts = [
    { value: Math.floor(seconds / 3600), unit: "hour" },
    { value: Math.floor((seconds % 3600) / 60), unit: "minute" },
    { value: seconds % 60, unit: "second" },
  ];
  return parts
    .filter(({ value }) => value > 0)
    .map(({ value, unit }) => new Intl.NumberFormat("en", { style: "unit", unit, unitDisplay: "long" }).format(value))
    .join(" ");
}

interface IShutdownTimeProps {
  label: string;
  stamp: number;
}

function ShutdownTime({ label, stamp }: IShutdownTimeProps): ReactElement {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <dt className="text-sm font-medium text-muted-foreground">{label}</dt>
      <dd>
        <time dateTime={new Date(stamp).toISOString()} className="flex flex-col">
          <span className="font-medium tabular-nums">{clock.format(stamp)}</span>
          <span className="text-sm text-muted-foreground">{calendar.format(stamp)}</span>
        </time>
      </dd>
    </div>
  );
}

export function IdleShutdownPage({ idle, title, client }: IIdleShutdownPageProps): ReactElement {
  const pending = useRef<AbortController | null>(null);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => () => pending.current?.abort(), []);

  async function restart(): Promise<void> {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setStarting(true);
    setError("");
    try {
      await client.restart(controller.signal, idle.stoppedAt);
      if (!controller.signal.aborted) client.reload();
    } catch (failure) {
      if (controller.signal.aborted) return;
      pending.current = null;
      setStarting(false);
      setError(failure instanceof Error && failure.message ? failure.message : "Reload the page and try again.");
    }
  }

  return (
    <StatusFrame
      context={location.hostname}
      title={title}
      message={`Devhost stopped ${idle.stack} after its idle timeout of ${describeTimeout(idle.timeoutMillis)}.`}
    >
      <div className="flex flex-col items-start gap-5">
        <dl className="grid w-full grid-cols-1 gap-4 rounded-lg border border-border bg-muted/40 p-4 min-[420px]:grid-cols-2">
          <ShutdownTime label="Last activity" stamp={idle.lastActivity} />
          <ShutdownTime label="Shut down" stamp={idle.stoppedAt} />
        </dl>
        <Button loading={starting} onClick={() => void restart()}>
          {starting ? "Restarting stack…" : "Restart stack"}
        </Button>
        {starting && <p role="status">Waiting for services to start.</p>}
        {error && <p role="alert">Could not restart the stack. {error}</p>}
      </div>
    </StatusFrame>
  );
}
