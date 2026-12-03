import type { StorybookConfig } from "@storybook/react-vite";
import { mergeConfig } from "vite";
import { optimizeDependencyEntries } from "../vite.config";
import { browserDependencies } from "./browserDependencies";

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

const config: StorybookConfig = {
  core: {
    allowedHosts: storybookAllowedHosts,
  },
  framework: {
    name: "@storybook/react-vite",
    options: {
      builder: {
        viteConfigPath: "vite.config.ts",
      },
    },
  },
  stories: [
    "../src/**/*.stories.@(ts|tsx)",
    "../scripts/**/*.stories.@(ts|tsx)",
    "../test-support/**/*.stories.@(ts|tsx)",
  ],
  addons: [],
  viteFinal(existingConfig) {
    return mergeConfig(existingConfig, {
      optimizeDeps: {
        include: [...optimizeDependencyEntries, ...browserDependencies],
        noDiscovery: true,
        rolldownOptions: {
          output: {
            strictExecutionOrder: true,
            codeSplitting: {
              groups: [
                { name: "tanstack-query-devtools", test: /[/\\]@tanstack[/\\]query-devtools[/\\]/ },
                { name: "tanstack-router-devtools", test: /[/\\]@tanstack[/\\]router-devtools-core[/\\]/ },
                { name: "tanstack-table-devtools", test: /[/\\]@tanstack[/\\]table-devtools[/\\]/ },
                { name: "tanstack-devtools-utils", test: /[/\\]@tanstack[/\\]devtools-utils[/\\]/ },
              ],
            },
          },
        },
      },
      server: {
        allowedHosts: storybookAllowedHosts,
      },
    });
  },
};

export default config;
