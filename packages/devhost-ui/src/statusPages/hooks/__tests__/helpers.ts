import { vi } from "@alexgorbatchev/bun-browser-test/runtime";
import type { IRecoveryClient, RecoveryState } from "../../types";

interface IRecoveryFixture {
  state: RecoveryState;
  client: {
    readStatus: ReturnType<typeof vi.fn<IRecoveryClient["readStatus"]>>;
    readWorktrees: ReturnType<typeof vi.fn<IRecoveryClient["readWorktrees"]>>;
    probe: ReturnType<typeof vi.fn<IRecoveryClient["probe"]>>;
    restart: ReturnType<typeof vi.fn<IRecoveryClient["restart"]>>;
    switchWorktree: ReturnType<typeof vi.fn<IRecoveryClient["switchWorktree"]>>;
    reload: ReturnType<typeof vi.fn<IRecoveryClient["reload"]>>;
  };
}

export function createRecoveryFixture(): IRecoveryFixture {
  const state: RecoveryState = {
    stack: "shop",
    service: "web",
    phase: "failed",
    title: "web exited",
    message: "Exit code 1",
    address: "localhost:1234",
    canRestart: true,
    logs: ["failure"],
    repositories: [],
  };
  const client = {
    readStatus: vi.fn<IRecoveryClient["readStatus"]>(async () => state),
    readWorktrees: vi.fn<IRecoveryClient["readWorktrees"]>(async () => []),
    probe: vi.fn<IRecoveryClient["probe"]>(async () => false),
    restart: vi.fn<IRecoveryClient["restart"]>(async () => {}),
    switchWorktree: vi.fn<IRecoveryClient["switchWorktree"]>(async () => {}),
    reload: vi.fn<IRecoveryClient["reload"]>(),
  };
  return { state, client };
}
