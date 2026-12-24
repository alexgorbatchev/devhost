import { createOwnedBrowserEnvironment } from "../../../../../../test-support/createOwnedBrowserEnvironment";
import { requestTabShare } from "../../../../src/devtools/features/visualAnnotations/requestTabShare";
import { launchDemoBrowser } from "../../launchDemoBrowser";

// Shares the recording browser's own tab with the request the devtools make, and reports what was shared.
const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch: (): Response =>
    new Response("<!doctype html><title>Shared tab</title><button>Share</button><output></output>", {
      headers: { "Content-Type": "text/html" },
    }),
});
const browser = await launchDemoBrowser(await createOwnedBrowserEnvironment(process.cwd()));
try {
  const page = await browser.newPage();
  await page.goto(server.url.href);
  await page.addScriptTag({ content: `window.requestTabShare = ${requestTabShare.toString()}` });
  await page.evaluate(`document.querySelector("button").addEventListener("click", async () => {
    const stream = await window.requestTabShare(navigator.mediaDevices).catch(String);
    document.querySelector("output").textContent =
      typeof stream === "string" ? stream : stream.getVideoTracks()[0].getSettings().displaySurface;
  })`);
  await page.getByRole("button", { name: "Share", exact: true }).click();
  const shared = page.locator("output:not(:empty)");
  await shared.waitFor({ timeout: 10_000 });
  console.log(await shared.innerText());
} finally {
  await browser.close();
  await server.stop(true);
}
