import { expect, it } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runCommand } from "../runCommand";

async function runFixture(fixtureName: string, fixtureArguments: string[] = []): Promise<string> {
  const directoryPath = await mkdtemp(join(tmpdir(), "unattended-"));
  try {
    return await runCommand([process.execPath, join(import.meta.dir, "fixtures", fixtureName), ...fixtureArguments], {
      cwd: directoryPath,
      env: { ...process.env, TMPDIR: "." },
      timeoutMs: 25_000,
    });
  } finally {
    await rm(directoryPath, { recursive: true, force: true });
  }
}

it("shares the recorded tab without anyone answering the tab picker", async () => {
  expect(await runFixture("shareTab.ts")).toBe("browser\n");
}, 30_000);

it("keeps requests off HTTP/2, which Chromium drops when a container starts", async () => {
  expect(await runFixture("readProtocol.ts")).toBe("http/1.1\n");
}, 30_000);

it("continues once the agent's result is on the page", async () => {
  expect(await runFixture("waitForAgent.ts", ["<h1>Fixed</h1>"])).toBe("fixed\n");
}, 30_000);

it("stops with the agent's request instead of answering it", async () => {
  const request = '<div data-testid="ApprovalRequests"><p>Run rm -rf build?</p><button>Allow</button></div>';
  expect(await runFixture("waitForAgent.ts", [request])).toBe(
    "The agent asked for an answer, which the recorder never gives: Run rm -rf build? Allow\n",
  );
}, 30_000);
