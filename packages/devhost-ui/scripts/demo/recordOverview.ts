import assert from "node:assert/strict";
import { join } from "node:path";
import type { Page } from "playwright";
import { clickWithIndicator } from "./clickWithIndicator";
import type { ChangeCaption, IDemoRuntime } from "./types";

export async function recordOverview(
  page: Page,
  runtime: IDemoRuntime,
  signal: AbortSignal,
  changeCaption: ChangeCaption,
): Promise<void> {
  await page.waitForTimeout(1_000);
  await clickWithIndicator(page, page.getByRole("button", { name: "Logs", exact: true }));
  const logs = page.getByRole("dialog", { name: "Service logs", exact: true });
  await logs.getByRole("listitem").first().waitFor();
  await page.screenshot({ path: join(runtime.directoryPath, "service-logs.png") });
  await page.waitForTimeout(4_000);
  await clickWithIndicator(page, logs.getByRole("button", { name: "Close", exact: true }));
  await logs.waitFor({ state: "hidden" });
  await changeCaption("Your stack and services are right in the toolbar.");
  const services = page.getByRole("button", { name: "Services: 2 of 2 up", exact: true });
  await clickWithIndicator(page, services);
  await page.getByRole("button", { name: "Restart api", exact: true }).waitFor();
  await page.waitForTimeout(3_000);
  signal.throwIfAborted();
  await clickWithIndicator(page, services);
  const worktrees = page.getByRole("button", { name: "Worktrees", exact: true });
  await clickWithIndicator(page, worktrees);
  const picker = page.getByTestId("WorktreePicker");
  await picker.waitFor();
  await picker.getByRole("button", { name: "Refresh worktrees", exact: true, disabled: false }).waitFor();
  assert(
    (await picker.getByRole("radio", { disabled: false }).count()) > 1,
    "The worktree picker did not discover multiple usable checkouts",
  );
  await changeCaption("Search your repository's worktrees without leaving the page.");
  await page.waitForTimeout(1_500);
  await picker
    .getByRole("searchbox", { name: "Find worktree", exact: true })
    .pressSequentially("polish", { delay: 120 });
  await picker.getByRole("radio").nth(1).waitFor({ state: "detached" });
  assert.equal(
    await picker.getByRole("radio").count(),
    1,
    "The worktree search did not narrow the list to one checkout",
  );
  await page.screenshot({ path: join(runtime.directoryPath, "worktrees.png") });
  await page.waitForTimeout(3_000);
  await clickWithIndicator(page, picker.getByRole("button", { name: "Cancel", exact: true }));
  await page.waitForTimeout(1_000);
}
