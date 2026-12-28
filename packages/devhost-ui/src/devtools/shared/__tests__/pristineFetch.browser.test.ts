import "../../../../test-support/setupBrowserTests";
import { afterEach, expect, test, vi } from "@alexgorbatchev/bun-browser-test/runtime";
import { activatePristineFetch, pristineFetch } from "../pristineFetch";

const originalFrames = new Set(document.querySelectorAll("iframe"));

afterEach(() => {
  vi.restoreAllMocks();
  [...document.querySelectorAll("iframe")]
    .filter((frame) => !originalFrames.has(frame))
    .forEach((frame) => frame.remove());
});

test("production control requests bypass a host page's patched fetch", async () => {
  const hostFetch = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("host mock intercepted request"));
  await expect(pristineFetch("data:text/plain,control")).rejects.toThrow("host mock intercepted request");
  hostFetch.mockClear();

  activatePristineFetch();
  const response = await pristineFetch("data:text/plain,control");
  expect(await response.text()).toBe("control");
  expect(hostFetch).not.toHaveBeenCalled();
});
