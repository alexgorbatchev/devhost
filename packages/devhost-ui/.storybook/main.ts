import { mergeRsbuildConfig } from "@rsbuild/core";
import type { StorybookConfig } from "storybook-react-rsbuild";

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
    name: "storybook-react-rsbuild",
    options: {
      builder: {
        rsbuildConfigPath: "rsbuild.config.ts",
      },
    },
  },
  stories: [
    "../src/**/*.stories.@(ts|tsx)",
    "../scripts/**/*.stories.@(ts|tsx)",
    "../test-support/**/*.stories.@(ts|tsx)",
  ],
  addons: [],
  rsbuildFinal(existingConfig) {
    return mergeRsbuildConfig(existingConfig, {
      dev:
        process.env.SB_RSBUILD_TEST_MINIMAL_DEV === "true"
          ? {
              hmr: false,
              liveReload: false,
            }
          : {},
      server: {
        cors: true,
      },
      tools: {
        rspack: {
          module: {
            rules: [
              {
                parser: {
                  dynamicImportMode: "eager",
                },
                test: /[/\\]@tanstack[/\\].*devtools/,
              },
            ],
          },
        },
      },
    });
  },
};

export default config;
