import { useEffect, useRef, useState } from "react";
import type { IRecoveryClient, IRecoveryFailure, IWorktreeSelection, RecoveryState } from "../types";

interface IRecoveryView {
  state: RecoveryState;
  failure: IRecoveryFailure | null;
  isBusy: boolean;
  isConnected: boolean;
  hasWorktrees: boolean;
  restart: () => Promise<void>;
  refresh: () => Promise<void>;
  select: (selection: IWorktreeSelection) => Promise<void>;
}

export function useRecovery(initial: RecoveryState, client: IRecoveryClient): IRecoveryView {
  const [state, setState] = useState(initial);
  const [failure, setFailure] = useState<IRecoveryFailure | null>(null);
  const [isBusy, setBusy] = useState(false);
  const [isConnected, setConnected] = useState(false);
  const [hasWorktrees, setWorktrees] = useState(initial.repositories.length === 0);
  const busy = useRef(false);
  const revision = useRef(0);
  const lifetime = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let hasLoadedWorktrees = initial.repositories.length === 0;
    async function poll(): Promise<void> {
      const startedAtRevision = revision.current;
      try {
        const next = await client.readStatus(controller.signal);
        if (!hasLoadedWorktrees && !busy.current) {
          next.repositories = await client.readWorktrees(controller.signal);
          hasLoadedWorktrees = true;
          setWorktrees(true);
        }
        if (controller.signal.aborted || startedAtRevision !== revision.current) return;
        setConnected(true);
        setState({
          ...next,
          title: next.phase === "ready" ? initial.title : next.title,
          message: next.phase === "ready" ? initial.message : next.message,
        });
        if (next.phase === "ready" && !busy.current && (await client.probe(controller.signal))) {
          if (!controller.signal.aborted && !busy.current && startedAtRevision === revision.current) client.reload();
        }
      } catch (error) {
        if (controller.signal.aborted || startedAtRevision !== revision.current) return;
        setConnected(false);
        setState((current) => ({ ...current, message: error instanceof Error ? error.message : String(error) }));
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(() => void poll(), 1000);
      }
    }
    void poll();
    return () => {
      controller.abort();
      clearTimeout(timer);
      lifetime.current = null;
    };
  }, [client, initial]);

  useEffect(() => {
    document.title = `${state.title} · devhost`;
  }, [state.title]);

  async function act(failureTitle: string, operation: IRecoveryClient["restart"]): Promise<void> {
    const controller = lifetime.current;
    if (busy.current || !controller || controller.signal.aborted) return;
    busy.current = true;
    revision.current++;
    setBusy(true);
    setFailure(null);
    try {
      await operation(controller.signal);
    } catch (error) {
      if (!controller.signal.aborted)
        setFailure({ title: failureTitle, cause: error instanceof Error ? error.message : String(error) });
    } finally {
      busy.current = false;
      revision.current++;
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  return {
    state,
    failure,
    isBusy,
    isConnected,
    hasWorktrees,
    restart: () => act("Restart failed", client.restart),
    refresh: () =>
      act("Could not refresh the worktrees", async (signal) => {
        const repositories = await client.readWorktrees(signal);
        if (!signal.aborted) {
          setState((current) => ({ ...current, repositories }));
          setWorktrees(true);
        }
      }),
    select: (selection) =>
      act("Could not switch the worktree", async (signal) => {
        await client.switchWorktree(selection, signal);
        if (!signal.aborted) client.reload();
      }),
  };
}
