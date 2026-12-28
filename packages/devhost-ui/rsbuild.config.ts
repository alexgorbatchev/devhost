import path from "node:path";
import { fileURLToPath } from "node:url";

import { defineConfig, type RsbuildPlugin } from "@rsbuild/core";
import { pluginReact } from "@rsbuild/plugin-react";
import tailwindcss from "@tailwindcss/postcss";
import postcss from "postcss";

const dirname: string = path.dirname(fileURLToPath(import.meta.url));
const devtoolsStylesheetPath: string = path.resolve(dirname, "src/devtools/shared/devtools.css");
const devtoolsCssTextPattern: RegExp = /\/src\/devtools\/shared\/devtoolsCssText\.ts$/;

/**
 * Gives `devtoolsStyles.ts` the compiled devtools stylesheet as text, which it installs into each shadow root. The
 * bundle build makes the same substitution for the shipped runtime; without one, `devtoolsCssText.ts` is empty.
 */
function inlineDevtoolsStylesheet(): RsbuildPlugin {
  return {
    name: "devhost-inline-devtools-stylesheet",
    setup(api): void {
      api.transform({ test: devtoolsCssTextPattern }, async ({ addDependency }): Promise<string> => {
        addDependency(devtoolsStylesheetPath);
        const rawCss: string = await Bun.file(devtoolsStylesheetPath).text();
        const compiledCss: string = (await postcss([tailwindcss()]).process(rawCss, { from: devtoolsStylesheetPath }))
          .css;

        return `export default ${JSON.stringify(compiledCss)};`;
      });
    },
  };
}

export default defineConfig({
  plugins: [pluginReact(), inlineDevtoolsStylesheet()],
  resolve: {
    alias: {
      "@": path.resolve(dirname, "src"),
    },
  },
  tools: {
    postcss: {
      postcssOptions: {
        plugins: [tailwindcss()],
      },
    },
  },
});
