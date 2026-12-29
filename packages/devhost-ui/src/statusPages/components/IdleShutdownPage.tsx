import { Button, IconText } from "@alexgorbatchev/shadcn";
import { RotateCwIcon } from "lucide-react";
import { type ReactElement, useEffect, useRef, useState } from "react";
import type { IRecoveryClient, StatusPageData } from "../types";

interface IIdleShutdownPageProps {
  idle: NonNullable<StatusPageData["idle"]>;
  title: string;
  status: number;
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
    <div className="group/entry flex min-w-0 flex-col gap-1">
      <dt className="text-sm font-medium text-muted-foreground">
        <IconText
          inline={false}
          line="text"
          gap="lg"
          startEnhancer={
            <span
              aria-hidden="true"
              className="block size-2 rounded-full bg-muted-foreground group-last/entry:bg-[var(--dh-warn)]"
            />
          }
        >
          {label}
        </IconText>
      </dt>
      <dd className="pl-5">
        <time dateTime={new Date(stamp).toISOString()} className="flex flex-col">
          <span className="font-medium tabular-nums">{clock.format(stamp)}</span>
          <span className="text-sm text-muted-foreground">{calendar.format(stamp)}</span>
        </time>
      </dd>
    </div>
  );
}

export function IdleShutdownPage({ idle, title, status, client }: IIdleShutdownPageProps): ReactElement {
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
    <main
      data-testid="IdleShutdownPage"
      aria-labelledby="title"
      className="page-frame mx-auto flex w-full max-w-3xl flex-col justify-center gap-4 p-4 wrap-anywhere sm:p-8"
    >
      <header className="flex flex-wrap items-baseline justify-between gap-x-5 gap-y-1">
        <p>devhost / {location.hostname}</p>
        <p className="text-sm text-muted-foreground">
          <strong className="font-semibold text-foreground">{status}</strong> Service unavailable
        </p>
      </header>
      <div className="grid gap-4 min-[520px]:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] min-[520px]:gap-x-10">
        <div className="flex flex-col gap-2">
          <h1 id="title" className="text-2xl leading-tight font-semibold">
            {title}
          </h1>
          <p id="message" className="text-sm text-muted-foreground" role="status">
            Devhost stopped {idle.stack} after its idle timeout of {describeTimeout(idle.timeoutMillis)}.
          </p>
        </div>
        <dl className="relative grid gap-3 self-center before:absolute before:top-2 before:bottom-0 before:left-1 before:w-px before:-translate-x-1/2 before:bg-border min-[520px]:col-start-2 min-[520px]:row-span-2 min-[520px]:row-start-1">
          <ShutdownTime label="Last activity" stamp={idle.lastActivity} />
          <ShutdownTime label="Shut down" stamp={idle.stoppedAt} />
        </dl>
        <div className="flex flex-col items-start gap-3">
          <Button loading={starting} onClick={() => void restart()}>
            <RotateCwIcon aria-hidden="true" data-icon="inline-start" />
            {starting ? "Restarting stack…" : "Restart stack"}
          </Button>
          {starting && <p role="status">Waiting for services to start.</p>}
          {error && <p role="alert">Could not restart the stack. {error}</p>}
        </div>
      </div>
    </main>
  );
}
