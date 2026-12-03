import { test, expect } from "@playwright/test";
import { getStoryContext, runStories } from "@alexgorbatchev/storybook-test-runner-bun";
import { z } from "zod";
import type { Page } from "playwright";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createOwnedBrowserEnvironment } from "../../../test-support/createOwnedBrowserEnvironment";
import { installStoryInput } from "../test-support/installStoryInput";

test("Storybook plays with trusted browser input", async ({ baseURL }) => {
  if (!baseURL) throw new Error("Storybook URL is missing");
  const runDirectoryPath = await mkdtemp(join(tmpdir(), "devhost-plays-"));
  const warnings = new WeakMap<Page, string[]>();
  try {
    const results = await runStories({
      url: baseURL,
      isolation: "component",
      workers: 4,
      includeTags: ["test"],
      excludeTags: ["!test"],
      timeout: 120_000,
      testNamePattern: process.env.DEVHOST_STORY_PATTERN,
      coverageDirectory: process.env.DEVHOST_STORY_PATTERN ? undefined : ".cache/coverage/stories",
      coverageFilter: "src/**",
      launchOptions: { env: await createOwnedBrowserEnvironment(runDirectoryPath) },
      async prepare({ page }) {
        const messages: string[] = [];
        warnings.set(page, messages);
        page.on("console", (message) => {
          const text = message.text();
          if (message.type() === "error" || message.type() === "warning") console.error(text);
          if (
            /Attempted to synchronously unmount a root while React was already rendering|\[jotai-devtools\]: automatic tree-shaking|The pseudo class ":(?:first|nth|nth-last)-child" is potentially unsafe when doing server-side rendering/.test(
              text,
            )
          ) {
            messages.push(text);
          }
        });
        await page.setViewportSize({ width: 1024, height: 768 });
        await installStoryInput(page);
        await page.goto(new URL("/iframe.html", baseURL).href);
        await page.evaluate("window.__STORYBOOK_PREVIEW__.ready()");
      },
      async preVisit(page, story) {
        const context = await getStoryContext(page, story);
        const globals = z
          .object({ viewport: z.object({ value: z.string() }).optional() })
          .parse(context.storyGlobals ?? {});
        const viewport = z
          .object({
            viewport: z
              .object({
                options: z
                  .record(z.string(), z.object({ styles: z.object({ width: z.string(), height: z.string() }) }))
                  .optional(),
              })
              .optional(),
          })
          .parse(context.parameters).viewport;
        const size = globals.viewport ? viewport?.options?.[globals.viewport.value]?.styles : undefined;
        await page.setViewportSize(
          size
            ? { width: Number.parseInt(size.width), height: Number.parseInt(size.height) }
            : { width: 1024, height: 768 },
        );
        console.log(`Story: ${story.title}: ${story.name}`);
      },
      async postVisit(page, story) {
        expect(warnings.get(page)?.splice(0), `${story.title}: ${story.name}: console warnings`).toEqual([]);
        console.log(`Passed: ${story.title}: ${story.name}`);
      },
    });
    expect(results.length, "matching Storybook plays").toBeGreaterThan(0);
    for (const result of results)
      expect.soft(result.error, `${result.story.title}: ${result.story.name}`).toBeUndefined();
  } finally {
    await rm(runDirectoryPath, { recursive: true });
  }
});
