import { Button, IconText } from "@alexgorbatchev/shadcn";
import { useState, type JSX } from "react";
import { PlayIcon, RotateCwIcon } from "lucide-react";

import { Icon } from "../../../../components/ui/Icon";

import { InlineNotice } from "../../../shared";
import type { IStoppedService } from "../../../shared/types";

interface IStoppedServicesProps {
  services: IStoppedService[];
  isBlocked: boolean;
  onStart: (serviceNames: string[]) => Promise<string | null>;
}

/** The services this run has not started, each with the action that starts it. */
export function StoppedServices({ services, isBlocked, onStart }: IStoppedServicesProps): JSX.Element {
  const [startingName, setStartingName] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const start = async (name: string): Promise<void> => {
    setStartingName(name);
    setErrorMessage(null);
    const message = await onStart([name]);
    setStartingName(null);
    setErrorMessage(message);
  };

  return (
    <div data-testid="StoppedServices">
      {errorMessage !== null ? <InlineNotice tone="danger">{errorMessage}</InlineNotice> : null}
      <p className="m-0 border-b border-border px-2.5 py-2 text-xs text-muted-foreground">
        Starting a service also starts the services it depends on. Running services keep running.
      </p>
      {isBlocked && startingName === null ? (
        <p
          className="m-0 flex items-center gap-1.5 border-b border-border bg-secondary px-2.5 py-1.5 text-xs text-warning"
          role="status"
        >
          <Icon glyph={RotateCwIcon} isSpinning size="sm" />
          <span>Waiting for the active restart or worktree switch to finish.</span>
        </p>
      ) : null}
      <ul className="m-0 list-none py-1">
        {services.map((service) => {
          const isStarting = startingName === service.name;

          return (
            <li
              key={service.name}
              className="flex min-h-7 items-center gap-2 px-2.5 py-1 hover:bg-secondary"
              data-testid="StoppedServices--service"
            >
              <span className="min-w-0 flex-1 truncate">{service.name}</span>
              <Button
                variant="secondary"
                aria-label={`Start ${service.name}`}
                disabled={isBlocked || startingName !== null}
                onClick={(): void => {
                  void start(service.name);
                }}
              >
                <IconText
                  startEnhancer={<Icon glyph={isStarting ? RotateCwIcon : PlayIcon} isSpinning={isStarting} />}
                  gap="sm"
                >
                  {isStarting ? "Starting…" : "Start"}
                </IconText>
              </Button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
