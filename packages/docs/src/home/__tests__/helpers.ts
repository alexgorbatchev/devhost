import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { build } from "astro";
import { chromium } from "playwright";
import type { Browser, Page } from "playwright";

import { createOwnedBrowserEnvironment } from "../../../../../test-support/createOwnedBrowserEnvironment";

type Cleanup = () => Promise<void>;

export interface IHomePageFixture {
  browser: Browser;
  url: string;
  open: () => Promise<Page>;
  close: Cleanup;
}

// Builds the home page alone, without the documentation around it, and serves it under the site's base path.
export async function createHomePageFixture(): Promise<IHomePageFixture> {
  const parentPath = tmpdir();
  const directoryPath = await mkdtemp(join(parentPath, "home-"));
  const outputPath = join(directoryPath, "dist");
  const cleanups: Cleanup[] = [() => rm(directoryPath, { recursive: true, force: true })];
  const close: Cleanup = async (): Promise<void> => {
    for (const cleanup of cleanups.toReversed()) await cleanup();
  };
  try {
    await build({
      configFile: false,
      root: resolve(import.meta.dir, "../../.."),
      site: "https://alexgorbatchev.github.io",
      base: "/devhost",
      outDir: outputPath,
      cacheDir: join(directoryPath, "cache"),
      publicDir: join(directoryPath, "public"),
      logLevel: "error",
    });
    const server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch: async (request): Promise<Response> => {
        const path = new URL(request.url).pathname.replace(/^\/devhost\//, "").replace(/^$/, "index.html");
        const file = Bun.file(join(outputPath, path));
        return (await file.exists()) ? new Response(file) : new Response("Not found", { status: 404 });
      },
    });
    cleanups.push(() => server.stop(true));
    const browser = await chromium.launch({ env: await createOwnedBrowserEnvironment(directoryPath) });
    cleanups.push(() => browser.close());
    const url = new URL("/devhost/", server.url).href;
    return {
      browser,
      url,
      open: async () => {
        const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, reducedMotion: "reduce" });
        await page.route("https://alexgorbatchev.github.io/**", (route) => route.abort());
        await page.goto(url);
        return page;
      },
      close,
    };
  } catch (error) {
    await close();
    throw error;
  }
}
