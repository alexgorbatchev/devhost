import type { Locator } from "playwright";

// Waits for a result of the agent's work. An unattended recording never answers a permission request or a question, so
// one that appears stops the recording at once instead of leaving it to time out.
export async function waitForAgent(result: Locator, pendingRequests: Locator, timeoutMs: number): Promise<void> {
  await result.or(pendingRequests).first().waitFor({ timeout: timeoutMs });
  if (await pendingRequests.isVisible()) {
    throw new Error(
      `The agent asked for an answer, which the recorder never gives: ${(await pendingRequests.innerText()).replaceAll(/\s+/g, " ")}`,
    );
  }
}
