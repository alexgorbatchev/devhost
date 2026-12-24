import { chromium } from "playwright";
import { createOwnedBrowserEnvironment } from "../../../../../../test-support/createOwnedBrowserEnvironment";
import { waitForAgent } from "../../waitForAgent";

// Waits for a heading while the page shows the markup this script is given shortly after the wait starts.
const browser = await chromium.launch({ env: await createOwnedBrowserEnvironment(process.cwd()) });
try {
  const page = await browser.newPage();
  await page.setContent("<main></main>");
  await page.evaluate((markup) => {
    setTimeout(() => {
      document.querySelector("main")!.innerHTML = markup;
    }, 100);
  }, process.argv[2] ?? "");
  await waitForAgent(page.getByRole("heading", { name: "Fixed" }), page.getByTestId("ApprovalRequests"), 10_000);
  console.log("fixed");
} catch (error) {
  console.log(error instanceof Error ? error.message : String(error));
} finally {
  await browser.close();
}
