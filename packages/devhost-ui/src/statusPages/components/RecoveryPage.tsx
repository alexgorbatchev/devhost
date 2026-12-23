import {
  Button,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  ErrorAlert,
  Separator,
} from "@alexgorbatchev/shadcn";
import type { ReactElement } from "react";
import { useRecovery } from "../hooks/useRecovery";
import type { IRecoveryClient, RecoveryState } from "../types";
import { LogScrollArea } from "./LogScrollArea";
import { RecoveryLogs } from "./RecoveryLogs";
import { RecoveryRepository } from "./RecoveryRepository";
import { StatusFrame } from "./StatusFrame";

interface IRecoveryPageProps {
  initial: RecoveryState;
  status: number;
  client: IRecoveryClient;
}

export function RecoveryPage({ initial, status, client }: IRecoveryPageProps): ReactElement {
  const recovery = useRecovery(initial, client);
  const { state, failure } = recovery;
  const isDisabled = recovery.isBusy || !recovery.isConnected;
  return (
    <StatusFrame status={status} title={state.title} message={state.message} context={state.stack}>
      <div className="flex min-w-0 flex-col gap-6">
        <p>
          Service: <strong>{state.service}</strong> · <code>{state.address}</code>
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <Button
            id="restart"
            type="button"
            disabled={isDisabled || !state.canRestart}
            onClick={() => void recovery.restart()}
          >
            Restart {state.service}
          </Button>
          {recovery.isBusy && <p role="status">Working…</p>}
        </div>
        {failure && (
          <ErrorAlert id="error" title={failure.title}>
            {failure.cause === state.message ? (
              <p>The cause is described above.{state.logs.length > 0 && " Check the recent logs below."}</p>
            ) : (
              <p className="whitespace-pre-wrap">{failure.cause}</p>
            )}
          </ErrorAlert>
        )}
        {state.repositories.length > 0 && (
          <section id="worktrees" aria-labelledby="worktrees-title" className="flex min-w-0 flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 id="worktrees-title">Worktrees</h2>
              <Button
                id="refresh-worktrees"
                type="button"
                variant="outline"
                disabled={isDisabled}
                onClick={() => void recovery.refresh()}
              >
                Refresh worktrees
              </Button>
            </div>
            {state.repositories.map((repository) => (
              <RecoveryRepository
                key={repository.id}
                repository={repository}
                isDisabled={isDisabled || !recovery.hasWorktrees}
                onSelect={recovery.select}
              />
            ))}
          </section>
        )}
        <Separator />
        <Collapsible defaultOpen>
          <CollapsibleTrigger id="logs-toggle" render={<Button variant="ghost" />}>
            Recent logs
          </CollapsibleTrigger>
          <CollapsibleContent>
            <LogScrollArea>
              <RecoveryLogs lines={state.logs} />
            </LogScrollArea>
          </CollapsibleContent>
        </Collapsible>
      </div>
    </StatusFrame>
  );
}
