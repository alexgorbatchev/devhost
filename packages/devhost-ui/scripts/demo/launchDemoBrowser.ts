import { chromium, type Browser } from "playwright";
import { viewport } from "./constants";

export async function launchDemoBrowser(env: NodeJS.ProcessEnv, captureScale: number = 1): Promise<Browser> {
  return await chromium.launch({
    env,
    // Full Chromium in its headless mode: the smaller headless shell cannot share a tab.
    channel: "chromium",
    // The recorder owns these signals so its finally block can stop the stack and remove routes.
    handleSIGINT: false,
    handleSIGTERM: false,
    args: [
      // The annotation scene shares its own tab. The tab picker is browser UI that no page script or recording can
      // reach, so Chromium accepts the request for the current tab itself.
      "--auto-accept-this-tab-capture",
      // The screencast records CSS pixels under an emulated device scale; only the window's own scale reaches it.
      ...(captureScale === 1
        ? []
        : [`--force-device-scale-factor=${captureScale}`, `--window-size=${viewport.width},${viewport.height}`]),
    ],
  });
}
