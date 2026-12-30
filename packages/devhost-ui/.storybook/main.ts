import { defineStorybookConfig } from "@alexgorbatchev/bun-browser-test/storybook";
import tailwindcss from "@tailwindcss/postcss";
import { fileURLToPath } from "node:url";
import postcss from "postcss";
import { eagerDevtoolsImports } from "./eagerDevtoolsImports";

const devtoolsStylesheetPath = fileURLToPath(new URL("../src/devtools/shared/devtools.css", import.meta.url));

const inlineDevtoolsStylesheet: Bun.BunPlugin = {
  name: "devhost-inline-devtools-stylesheet",
  setup(builder): void {
    builder.onLoad({ filter: /\/src\/devtools\/shared\/devtoolsCssText\.ts$/ }, async () => {
      const rawCss = await Bun.file(devtoolsStylesheetPath).text();
      const result = await postcss([tailwindcss()]).process(rawCss, { from: devtoolsStylesheetPath });
      return { contents: `export default ${JSON.stringify(result.css)};`, loader: "js" };
    });
  },
};

function readStorybookAllowedHosts(): string[] {
  const allowedHostsText = process.env.__VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS;
  if (!allowedHostsText) {
    return [];
  }

  return [
    ...new Set(
      allowedHostsText
        .split(",")
        .map((value) => value.trim())
        .filter((value) => value !== ""),
    ),
  ];
}

const storybookAllowedHosts: string[] = readStorybookAllowedHosts();

export default defineStorybookConfig({
  core: {
    allowedHosts: storybookAllowedHosts,
  },
  stories: [
    "../src/**/*.stories.@(ts|tsx)",
    "../scripts/**/*.stories.@(ts|tsx)",
    "../test-support/**/*.stories.@(ts|tsx)",
  ],
  addons: [],
  bunFinal(config) {
    return { ...config, plugins: [...(config.plugins ?? []), inlineDevtoolsStylesheet, eagerDevtoolsImports] };
  },
});
