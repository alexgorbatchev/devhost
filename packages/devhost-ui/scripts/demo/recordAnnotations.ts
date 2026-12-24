import assert from "node:assert/strict";
import { join } from "node:path";
import type { Page } from "playwright";
import { clickWithIndicator } from "./clickWithIndicator";
import type { ChangeCaption, IDemoRuntime, MarkPoster } from "./types";
import { waitForAgent } from "./waitForAgent";

export async function recordAnnotations(
  page: Page,
  runtime: IDemoRuntime,
  signal: AbortSignal,
  changeCaption: ChangeCaption,
  markPoster: MarkPoster,
): Promise<void> {
  const heading = page.getByRole("heading", { name: "Devtools playground", exact: true });
  await heading.waitFor();
  await page.waitForTimeout(2_000);
  await page.keyboard.down("Alt");
  try {
    await heading.hover();
    await page.waitForTimeout(1_500);
    await clickWithIndicator(page, heading);
  } finally {
    await page.keyboard.up("Alt");
  }
  const chat = page.getByRole("complementary", { name: "Agent chat", exact: true });
  await chat.waitFor();
  const sourcePath = runtime.env.DEVHOST_DEMO_EDIT_FILE;
  assert(sourcePath);
  // The manifest's chat prompt keeps the agent to one edit of the copied source, so the message reads like a person's.
  // Chat stays compact, so the heading is in view when the agent changes it. A new browser profile starts with Codex and
  // its configured model.
  await chat
    .getByRole("textbox", { name: "Message input", exact: true })
    .pressSequentially("Change this heading to 'Local domains. Live fixes.'", { delay: 25 });
  markPoster();
  await page.screenshot({ path: join(runtime.directoryPath, "annotation-draft.png") });
  // The finished message stays readable before the Share Tab tooltip covers its end.
  await page.waitForTimeout(1_500);
  await clickWithIndicator(page, chat.getByRole("button", { name: "Share Tab", exact: true }));
  await chat.getByRole("button", { name: "Stop Sharing", exact: true }).waitFor();
  await clickWithIndicator(page, chat.getByRole("button", { name: "Send Message", exact: true }));
  await clickWithIndicator(
    page,
    page
      .getByRole("dialog", { name: "Share Screenshot", exact: true })
      .getByRole("button", { name: "Share Whole Tab", exact: true }),
  );
  const pendingRequests = chat.getByTestId("ApprovalRequests");
  await waitForAgent(chat.getByRole("status").filter({ hasText: "codex · running" }), pendingRequests, 60_000);
  await changeCaption("Codex is working on the selected page context.");
  await page.screenshot({ path: join(runtime.directoryPath, "agent-working.png") });
  await waitForAgent(
    page.getByRole("heading", { name: "Local domains. Live fixes.", exact: true }),
    pendingRequests,
    180_000,
  );
  signal.throwIfAborted();
  assert(
    (await Bun.file(sourcePath).text()).includes("Local domains. Live fixes."),
    "The native agent did not edit the copied playground source",
  );
  await changeCaption("The heading updates live from the source edit.");
  await waitForAgent(chat.getByRole("status").filter({ hasText: "codex · idle" }), pendingRequests, 180_000);
  await clickWithIndicator(page, chat.getByRole("button", { name: "Collapse Chat", exact: true }));
  await page.screenshot({ path: join(runtime.directoryPath, "agent-live-fix.png") });
  await page.waitForTimeout(6_000);
}
