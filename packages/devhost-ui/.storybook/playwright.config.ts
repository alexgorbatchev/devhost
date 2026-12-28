import { defineConfig } from "@playwright/test";
import { resolve } from "node:path";

if (!process.env.DEVHOST_UI_STORYBOOK_TEST_PORT) {
  const reservation = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() });
  process.env.DEVHOST_UI_STORYBOOK_TEST_PORT = String(reservation.port);
  reservation.stop(true);
}
const port = process.env.DEVHOST_UI_STORYBOOK_TEST_PORT;
const url = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: import.meta.dirname,
  testMatch: "stories.pw.ts",
  workers: 1,
  retries: 0,
  timeout: 600_000,
  outputDir: "../.cache/storybook-results",
  reporter: "list",
  use: { baseURL: url },
  webServer: {
    cwd: resolve(import.meta.dirname, ".."),
    command: `SB_RSBUILD_TEST_MINIMAL_DEV=true bun ./node_modules/.bin/storybook dev --ci --host 127.0.0.1 --port ${port} --exact-port`,
    url: `${url}/index.json`,
    timeout: 120_000,
    reuseExistingServer: false,
    gracefulShutdown: { signal: "SIGTERM", timeout: 10_000 },
  },
});
