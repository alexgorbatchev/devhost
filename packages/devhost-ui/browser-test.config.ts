import path from "node:path";
import { fileURLToPath } from "node:url";

import { defineConfig } from "@alexgorbatchev/bun-browser-test";
import tailwindcss from "@tailwindcss/postcss";
import postcss from "postcss";

const dirname: string = path.dirname(fileURLToPath(import.meta.url));
const devtoolsStylesheetPath: string = path.resolve(dirname, "src/devtools/shared/devtools.css");
const devtoolsCssTextPath: string = path.resolve(dirname, "src/devtools/shared/devtoolsCssText.ts");

let compiledDevtoolsCssPromise: Promise<string> | undefined;

async function readCompiledDevtoolsCss(): Promise<string> {
  if (compiledDevtoolsCssPromise === undefined) {
    compiledDevtoolsCssPromise = (async (): Promise<string> => {
      const rawCss: string = await Bun.file(devtoolsStylesheetPath).text();
      return (await postcss([tailwindcss()]).process(rawCss, { from: devtoolsStylesheetPath })).css;
    })();
  }

  return compiledDevtoolsCssPromise;
}

// The tests that need a browser run in Chromium: hook tests, whose hooks listen to the page, hit-test it, measure it,
// and follow its media queries, and `*.browser.test.ts` files, whose modules query and change the DOM.
export default defineConfig({
  suites: {
    browser: {
      commands: {
        async wheel(ctx, selector: string, deltaX: number, deltaY: number): Promise<void> {
          const box = await ctx.page.locator(selector).first().boundingBox();
          if (box === null) {
            throw new Error(`Wheel target not found or not visible: ${selector}`);
          }

          await ctx.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
          await ctx.page.mouse.wheel(deltaX, deltaY);
        },
      },
      coverage: {
        include: (filePath: string): boolean =>
          /\.[tj]sx?$/.test(filePath) && !filePath.includes("/__tests__/") && !filePath.includes("/stories/"),
        outFile: ".cache/coverage/browser/coverage-final.json",
        root: "src",
      },
      include: ["src/**/hooks/__tests__/*.test.ts", "src/**/*.browser.test.ts"],
      async transform(code: string, filePath: string): Promise<string> {
        if (filePath === devtoolsCssTextPath) {
          const compiledCss: string = await readCompiledDevtoolsCss();
          return `export default ${JSON.stringify(compiledCss)};`;
        }

        return code;
      },
    },
  },
});
