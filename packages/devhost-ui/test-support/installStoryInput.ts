import type { Page } from "playwright";
import type { IStoryInputRequest } from "./nativeStoryInputTypes";

/** Keeps input trusted, including inside shadow roots, without a browser-side test framework. */
export async function installStoryInput(page: Page): Promise<void> {
  await page.exposeBinding("devhostStoryInput", async (_source, request: IStoryInputRequest) => {
    const { action, options, text, phase, point } = request;
    if (action === "clipboard") {
      await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
      await page.bringToFront();
      return;
    }
    if (action === "press" || action === "type") {
      if (text === undefined) throw new Error("Keyboard input is missing");
      if (action === "press") await page.keyboard.press(text);
      else await page.keyboard.type(text);
      return;
    }
    if (action === "mouse") {
      if (!point || !phase) throw new Error("Mouse coordinates or phase are missing");
      if (phase === "mouseMoved") await page.mouse.move(point.x, point.y);
      else if (phase === "mousePressed") await page.mouse.down();
      else await page.mouse.up();
      return;
    }
    if (!request.target) throw new Error("Input target is missing");
    const target = page.locator(request.target);
    if (action === "click") await target.click({ position: options?.position });
    else if (action === "fill") {
      if (text === undefined) throw new Error("Fill text is missing");
      await target.fill(text);
    } else if (action === "wheel") {
      await target.hover();
      await page.mouse.wheel(options?.delta?.x ?? 0, options?.delta?.y ?? 0);
    } else {
      if (!request.source) throw new Error("Drag source is missing");
      const source = page.locator(request.source);
      await source.hover({ position: options?.sourcePosition });
      const bounds = await target.boundingBox();
      if (!bounds) throw new Error("Drag target has no visible bounds");
      const destination = options?.targetPosition ?? { x: bounds.width / 2, y: bounds.height / 2 };
      await page.mouse.down();
      try {
        await page.mouse.move(bounds.x + destination.x, bounds.y + destination.y, { steps: 5 });
      } finally {
        await page.mouse.up();
      }
    }
  });
}
