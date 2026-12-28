import "../../../../test-support/setupBrowserTests";
import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test } from "@alexgorbatchev/bun-browser-test/runtime";
import { installMockFetch, type IInstalledMockFetch } from "../../../../test-support/installMockFetch";
import { useActivityAgents } from "../useActivityAgents";

const AGENTS_URL = "/__devhost__/agents?chatTarget=project";
const agent = {
  key: "codex:1",
  harness: "codex",
  state: "working",
  name: "fix heading",
  subdirectory: ".",
  lastActivity: 1,
  isOwned: false,
};

let fetches: IInstalledMockFetch;

beforeEach(() => {
  fetches = installMockFetch();
});
afterEach(() => {
  fetches.restore();
});

/** Refreshes now instead of after the interval. A hidden tab becoming visible again is what sends this. */
function refreshAsWhenShownAgain(): void {
  document.dispatchEvent(new Event("visibilitychange"));
}

function answer(agents: readonly object[]): Response {
  return new Response(JSON.stringify({ agents }), { headers: { "content-type": "application/json" } });
}

test("names agents by key and keeps agents that have stopped", async () => {
  fetches.fetch.mockResolvedValueOnce(answer([agent]));
  const hook = renderHook(() => useActivityAgents(AGENTS_URL));
  expect(hook.result.current.isLoaded).toBe(false);
  await waitFor(() => expect(hook.result.current.agents.get("codex:1")?.name).toBe("fix heading"));
  expect(hook.result.current.isLoaded).toBe(true);
  expect(fetches.fetch).toHaveBeenCalledWith(AGENTS_URL, expect.objectContaining({ signal: expect.any(AbortSignal) }));

  fetches.fetch.mockResolvedValueOnce(answer([{ ...agent, key: "pi:2", harness: "pi", name: undefined }]));
  refreshAsWhenShownAgain();
  await waitFor(() => expect(hook.result.current.agents.has("pi:2")).toBe(true));
  expect(hook.result.current.agents.has("codex:1")).toBe(true);
  hook.unmount();
});

test("a first scan that fails still ends the wait for agents", async () => {
  fetches.fetch.mockRejectedValueOnce(new Error("offline"));
  const hook = renderHook(() => useActivityAgents(AGENTS_URL));
  await waitFor(() => expect(hook.result.current.isLoaded).toBe(true));
  expect(hook.result.current.agents.size).toBe(0);
  hook.unmount();
});

test("a failed scan keeps the names it had", async () => {
  fetches.fetch.mockResolvedValueOnce(answer([agent]));
  const hook = renderHook(() => useActivityAgents(AGENTS_URL));
  await waitFor(() => expect(hook.result.current.agents.size).toBe(1));
  fetches.fetch.mockResolvedValueOnce(new Response("scan failed", { status: 500 }));
  refreshAsWhenShownAgain();
  await waitFor(() => expect(fetches.fetch).toHaveBeenCalledTimes(2));
  fetches.fetch.mockRejectedValueOnce(new Error("offline"));
  refreshAsWhenShownAgain();
  await waitFor(() => expect(fetches.fetch).toHaveBeenCalledTimes(3));
  expect(hook.result.current.agents.get("codex:1")?.name).toBe("fix heading");
  hook.unmount();
});
