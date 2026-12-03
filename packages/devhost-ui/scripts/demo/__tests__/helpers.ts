import assert, { AssertionError } from "node:assert/strict";
import { rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { chromium, type Browser } from "playwright";
import { createOwnedBrowserEnvironment } from "../../../../../test-support/createOwnedBrowserEnvironment";
import { createDemoPage } from "../createDemoPage";
import { createDemoRuntime } from "../createDemoRuntime";
import { recordBrowserScene } from "../recordBrowserScene";
import type { IDemoRuntime } from "../types";

// An animated image as a browser decodes it.
export interface IAnimation {
  width: number;
  height: number;
  // How many times the animation plays again after the first time; Infinity when it loops forever.
  repetitionCount: number;
  // Seconds, the frames' durations added up.
  duration: number;
  // Each frame's average color as red, green and blue from 0 to 255, in the order the frames play.
  colors: number[][];
}

// What a stand-in for a starting devhost stack answers with.
export interface IStartingStackState {
  isApiUp: boolean;
  isPageHealthy: boolean;
}

let documentRequests = 0;
const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch: (request): Response => {
    if (new URL(request.url).pathname === "/") documentRequests += 1;
    return new Response(
      '<!doctype html><main><span class="react-logo">Ready</span><button>Services: 2 of 2 up</button><input aria-label="Recorded value"></main>',
      { headers: { "Content-Type": "text/html" } },
    );
  },
});
const fixtureRuntime = await createDemoRuntime(resolve(import.meta.dir, "../../../../.."), "recording-test.localhost");
const directoryPath = fixtureRuntime.directoryPath;
const runtime: IDemoRuntime = {
  ...fixtureRuntime,
  url: server.url.href,
};
let browser: Browser | undefined;
try {
  // The test that runs this script gives it a working directory of its own.
  browser = await chromium.launch({ env: await createOwnedBrowserEnvironment(process.cwd()) });
  const page = await createDemoPage(browser, runtime);
  const signal = new AbortController().signal;
  const first = await recordBrowserScene(
    page,
    {
      id: "first",
      caption: "First scene",
      record: async (currentPage): Promise<void> => {
        await currentPage.getByRole("textbox", { name: "Recorded value" }).fill("Preserved between scenes");
      },
    },
    runtime,
    signal,
  );
  const second = await recordBrowserScene(
    page,
    {
      id: "second",
      caption: "Second scene",
      record: async (currentPage, _runtime, _signal, _changeCaption, markPoster): Promise<void> => {
        assert.equal(
          await currentPage.getByRole("textbox", { name: "Recorded value" }).inputValue(),
          "Preserved between scenes",
        );
        markPoster();
      },
    },
    runtime,
    signal,
  );
  const loadsBeforeReload = documentRequests;
  const retainedValue = await page.getByRole("textbox", { name: "Recorded value" }).inputValue();
  assert.equal(loadsBeforeReload, 1);
  assert.deepEqual(await Bun.file(join(directoryPath, "first-navigations.json")).json(), []);
  assert.deepEqual(await Bun.file(join(directoryPath, "second-navigations.json")).json(), []);
  let reloadError: unknown;
  try {
    await recordBrowserScene(
      page,
      {
        id: "reload",
        caption: "An intentional reload must fail",
        record: async (currentPage): Promise<void> => {
          await currentPage.reload();
        },
      },
      runtime,
      signal,
    );
  } catch (error) {
    reloadError = error;
  }
  assert(reloadError instanceof AssertionError);
  assert.deepEqual(reloadError.actual, [runtime.url]);
  assert.deepEqual(reloadError.expected, []);
  assert.equal(documentRequests, 2);
  const restarted = await page.screencast.start({ path: join(directoryPath, "raw/after-failure.webm") });
  await restarted.dispose();
  console.log(
    JSON.stringify({
      loadsBeforeReload,
      retainedValue,
      clips: first.length + second.length,
      markedPosters: [...first, ...second].map((clip) => clip.poster !== undefined),
      rejectedReload: reloadError instanceof AssertionError,
    }),
  );
} finally {
  await browser?.close();
  await server.stop(true);
  await rm(directoryPath, { recursive: true, force: true });
}
