import { E2E_TEMPORARY_PATH } from "../../../../../../../test-support/constants";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, symlink } from "node:fs/promises";
import { resolve } from "node:path";
import type { DevframeViewIframe } from "@devframes/hub";
import type { DevframeClientContext } from "@devframes/hub/client";
import type { Page } from "playwright";
import { chromium } from "playwright";
import type { BrowserContext } from "playwright";
import tailwindPlugin from "bun-plugin-tailwind";
import { z } from "zod";

import { createOwnedBrowserEnvironment } from "../../../../../../../test-support/createOwnedBrowserEnvironment";
import { stopTestProcessGroup } from "../../../../../../../test-support/stopTestProcessGroup";

export type NativeVueHostTest = (hosts: readonly INativeVueHost[], browser: BrowserContext) => Promise<void>;

export interface INativeVueHost {
  url: string;
  rootPath: string;
  controlUrl: string;
  readAuthorizationCode: () => Promise<string>;
  close: () => Promise<void>;
}

export interface INativeVueHostOptions {
  base?: string;
  optimizedDependencies?: string[];
  visibility?: "normal" | "passive" | "hidden";
}

interface IVueNativeFixture {
  readContext: () => DevframeClientContext;
  readVueEntry: () => DevframeViewIframe;
  replaceDock: () => void;
}

declare global {
  interface Window {
    nativeVueFixture: IVueNativeFixture;
  }
}

export type ReadClickCount = () => number;
export type CountClick = () => void;

export interface IJotaiInspectorFixture {
  root: HTMLElement;
  /** How often a launcher the inspector rendered itself was clicked. */
  readOpenCount: ReadClickCount;
  readCloseCount: ReadClickCount;
  /** Renders a new launcher in place of the current one and returns how often that one was clicked. */
  replaceLauncher: () => ReadClickCount;
}

export interface ITanStackShellFixture {
  root: HTMLElement;
  readOpenCount: ReadClickCount;
  readCloseCount: ReadClickCount;
}

const repositoryRoot = resolve(import.meta.dir, "../../../../../../..");

// Every devframe package must be the release devhost-ui depends on: a newer one, which the Vite devtools allow, imports
// exports that release lacks.
const DEVFRAME_PACKAGE_NAMES = [
  "devframe",
  "@devframes/agentic",
  "@devframes/hub",
  "@devframes/hub-ui",
  "@devframes/json-render",
  "@devframes/json-render-ui",
  "@devframes/plugin-inspect",
  "@devframes/plugin-inspect--assets",
  "@devframes/plugin-messages",
  "@devframes/plugin-messages--assets",
  "@devframes/plugin-terminals",
  "@devframes/plugin-terminals--assets",
  "@devframes/service-open",
  "@devframes/vite",
];
const devhostUiManifestSchema = z.object({ dependencies: z.object({ devframe: z.string() }) });

async function readDevframeVersion(): Promise<string> {
  const manifest = devhostUiManifestSchema.parse(
    await Bun.file(resolve(repositoryRoot, "packages/devhost-ui/package.json")).json(),
  );
  return manifest.dependencies.devframe;
}

export async function startNativeVueHost(options: INativeVueHostOptions = {}): Promise<INativeVueHost> {
  const dependenciesPath = resolve(repositoryRoot, ".cache/test-dependencies/vue-native-host");
  const devframeVersion = await readDevframeVersion();
  await mkdir(dependenciesPath, { recursive: true });
  await Bun.write(
    resolve(dependenciesPath, "package.json"),
    JSON.stringify({
      private: true,
      type: "module",
      dependencies: {
        vue: "3.5.43",
        vite: "8.3.3",
        "@vitejs/plugin-vue": "6.0.9",
        "vite-plugin-vue-devtools": "9.0.0-beta.1",
        "@vitejs/devtools": "0.7.6",
        "@vitejs/devtools-kit": "0.7.6",
        "@devframes/hub": devframeVersion,
        "@devframes/hub-ui": devframeVersion,
        "@devframes/agentic": devframeVersion,
        devframe: devframeVersion,
      },
      overrides: Object.fromEntries(DEVFRAME_PACKAGE_NAMES.map((name) => [name, devframeVersion])),
    }),
  );
  const install = Bun.spawn(["bun", "install"], {
    cwd: dependenciesPath,
    stdout: "pipe",
    stderr: "pipe",
    timeout: 60000,
  });
  const [installOutput, installError, installExit] = await Promise.all([
    new Response(install.stdout).text(),
    new Response(install.stderr).text(),
    install.exited,
  ]);
  assert.equal(installExit, 0, installOutput + installError);
  const rootPath = await mkdtemp(resolve(E2E_TEMPORARY_PATH, "devhost-vue-"));
  let serverProcess: Bun.Subprocess<"ignore", "pipe", "pipe">;
  try {
    serverProcess = await startNativeVueServer(rootPath, dependenciesPath, options);
  } catch (error) {
    await rm(rootPath, { recursive: true, force: true });
    throw error;
  }
  return waitForNativeVueHost(rootPath, serverProcess);
}

async function startNativeVueServer(
  rootPath: string,
  dependenciesPath: string,
  options: INativeVueHostOptions,
): Promise<Bun.Subprocess<"ignore", "pipe", "pipe">> {
  await symlink(resolve(dependenciesPath, "node_modules"), resolve(rootPath, "node_modules"), "dir");
  const hostRootPath = resolve(rootPath, "host");
  await mkdir(hostRootPath, { recursive: true });
  const fixturePath = resolve(import.meta.dir, "fixtures/vueHost");
  for await (const filename of new Bun.Glob("*").scan(fixturePath))
    await Bun.write(resolve(hostRootPath, filename), Bun.file(resolve(fixturePath, filename)));
  const stylesheetPath = resolve(repositoryRoot, "packages/devhost-ui/src/devtools/shared/devtools.css");
  const stylesheet = await Bun.build({ entrypoints: [stylesheetPath], plugins: [tailwindPlugin], minify: true });
  assert(stylesheet.success);
  const css = stylesheet.outputs[0];
  assert(css);
  const bundle = await Bun.build({
    entrypoints: [resolve(import.meta.dir, "fixtures/mountVueLauncherHarness.tsx")],
    target: "browser",
    define: { "process.env.NODE_ENV": JSON.stringify("development") },
    files: {
      [resolve(repositoryRoot, "packages/devhost-ui/src/devtools/shared/devtoolsCssText.ts")]:
        `export default ${JSON.stringify(await css.text())};`,
    },
  });
  assert(bundle.success, bundle.logs.map(String).join("\n"));
  const artifact = bundle.outputs[0];
  assert(artifact);
  await Bun.write(resolve(hostRootPath, "launcher.js"), artifact);
  return Bun.spawn(["bun", resolve(hostRootPath, "serve.mjs")], {
    detached: true,
    cwd: hostRootPath,
    stdout: "pipe",
    stderr: "pipe",
    env: {
      ...process.env,
      // The host keeps its instance registry and devtools state in the home directory; this one belongs to the run.
      HOME: resolve(rootPath, "home"),
      NODE_ENV: "development",
      NATIVE_VUE_BASE: options.base,
      NATIVE_VUE_OPTIMIZE_DEPS: JSON.stringify(options.optimizedDependencies ?? []),
      NATIVE_VUE_VISIBILITY: options.visibility,
    },
  });
}

async function waitForNativeVueHost(
  rootPath: string,
  serverProcess: Bun.Subprocess<"ignore", "pipe", "pipe">,
): Promise<INativeVueHost> {
  let output = "";
  const { promise: ready, resolve: resolveReady } = Promise.withResolvers<string>();
  const { promise: authorizationCode, resolve: resolveAuthorizationCode } = Promise.withResolvers<string>();
  const consume = async (stream: ReadableStream<Uint8Array>): Promise<void> => {
    const reader = stream.getReader();
    const decoder = new TextDecoder();
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      output += decoder.decode(chunk.value, { stream: true });
      const url = output.match(/FIXTURE_READY (http:\/\/[^\s]+)/)?.[1];
      if (url !== undefined) resolveReady(url);
      const code = Bun.stripANSI(output).match(/auth code\s+(\d{6})/)?.[1];
      if (code !== undefined) resolveAuthorizationCode(code);
    }
  };
  const consumed = Promise.all([consume(serverProcess.stdout), consume(serverProcess.stderr)]);
  let closing: Promise<void> | undefined;
  const close = (): Promise<void> => {
    closing ??= (async () => {
      await stopTestProcessGroup(serverProcess);
      try {
        await consumed;
      } finally {
        await rm(rootPath, { recursive: true, force: true });
      }
    })();
    return closing;
  };
  try {
    const url = await withNativeDeadline(
      Promise.race([
        ready,
        serverProcess.exited.then((code) => {
          assert.fail(`Native Vue host exited ${code}: ${redactNativeOutput(output)}`);
        }),
      ]),
      "Native Vue host startup",
    );
    const controlUrl = output.match(/FIXTURE_CONTROL (http:\/\/[^\s]+)/)?.[1];
    assert(controlUrl);
    return {
      url,
      rootPath,
      controlUrl,
      readAuthorizationCode: () => withNativeDeadline(authorizationCode, "Native Vue authorization code"),
      close,
    };
  } catch (error) {
    await close();
    throw error;
  }
}

export async function withNativeVueHosts(
  options: readonly INativeVueHostOptions[],
  run: NativeVueHostTest,
): Promise<void> {
  const hosts: INativeVueHost[] = [];
  let browser: BrowserContext | undefined;
  try {
    for (const hostOptions of options) hosts.push(await startNativeVueHost(hostOptions));
    const first = hosts[0];
    assert(first);
    browser = await chromium.launchPersistentContext(`${first.rootPath}/profile`, {
      headless: true,
      artifactsDir: `${first.rootPath}/artifacts`,
      env: await createOwnedBrowserEnvironment(first.rootPath),
    });
    await run(hosts, browser);
  } finally {
    try {
      await browser?.close();
    } finally {
      const results = await Promise.allSettled(hosts.map((host) => host.close()));
      for (const result of results) assert.equal(result.status, "fulfilled", JSON.stringify(result));
    }
  }
}

async function withNativeDeadline<Value>(promise: Promise<Value>, operation: string): Promise<Value> {
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<Value>((_resolve, reject) => {
        timeoutId = setTimeout(() => reject(new Error(`${operation} timed out after 30000ms`)), 30000);
      }),
    ]);
  } finally {
    clearTimeout(timeoutId);
  }
}

function redactNativeOutput(output: string): string {
  return Bun.stripANSI(output)
    .replace(/(auth code\s+)\d{6}/g, "$1[redacted]")
    .replace(/devframe_otp=\d{6}/g, "devframe_otp=[redacted]");
}

export async function authorizeNativeVueHost(page: Page, host: INativeVueHost): Promise<void> {
  // Finish the native initial trust handshake before opening its authorization view.
  await page.waitForFunction(() => window.nativeVueFixture?.readContext()?.connection.status === "unauthorized");
  await page.getByRole("button", { name: "Unauthorized", exact: true }).press("Enter");
  await page.getByRole("textbox", { name: "Digit 1 of 6", exact: true }).waitFor();
  const code = await host.readAuthorizationCode();
  // Once trusted, the native client fetches the dock list, applies it and posts it back to the server. A dock change that
  // reaches the page before that fetched list does is overwritten by it for good, so wait until the list was applied.
  const dockListReturned = page.waitForResponse((response) => {
    const body = response.request().postData() ?? "";
    return body.includes('"devframe:rpc:server-state:set"') && body.includes('"devframe:docks"');
  });
  await page.getByRole("textbox", { name: "Digit 1 of 6", exact: true }).pressSequentially(code, { delay: 30 });
  await Promise.all([dockListReturned, page.getByRole("button", { name: "Settings", exact: true }).waitFor()]);
}

export async function waitForNativeVueEntry(page: Page): Promise<void> {
  await page.waitForFunction(() =>
    window.nativeVueFixture
      ?.readContext()
      ?.docks.entries.some(
        (entry) =>
          entry.id === "vue-devtools" &&
          entry.type === "iframe" &&
          entry.frameId === "vue-devtools" &&
          entry.badge === "Live",
      ),
  );
}

export async function revealNativeVueHost(page: Page): Promise<void> {
  await page.waitForFunction(
    () =>
      window.nativeVueFixture?.readContext() !== undefined &&
      customElements.get("devframes-dock-embedded") !== undefined,
  );
  if (await page.evaluate(() => window.nativeVueFixture.readContext().panel.state.state === "hidden"))
    await page.keyboard.press("Alt+Shift+D");
  await page.locator("devframes-dock-embedded").waitFor({ state: "attached" });
}
