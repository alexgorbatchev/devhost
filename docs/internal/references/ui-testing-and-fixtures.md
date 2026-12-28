---
created_on: 2026-12-26 05:23
last_modified: 2026-12-28 15:47
status: current
---

# UI testing, coverage, and third-party browser fixtures

Maintained internal reference for `packages/devhost-ui/`. Covers unified line coverage, Chromium browser/hook tests (`bun-browser-test`), Storybook play tests (`storybook-react-rsbuild`), owned browser environments, native tab capture, and real-library third-party fixtures (TanStack, Jotai, Vue 9, Redux).

See also: [Test artifact ownership](test-artifacts.md) and [External devtools internals](external-devtools-internals.md).

## Unified coverage (`just ui coverage`)

- Coverage is one combined figure across the package: `bun test` (LCOV), `bun-browser-test` (Istanbul JSON), and Storybook play tests (LCOV) each cover different code and write reports under `.cache/coverage/`.
- `just ui coverage` (final step of `just ui check`) merges those reports with `scripts/lineCoverage/reportCoverage.ts`, prints one table covering `src/` and `scripts/` (excluding tests, stories, and fixtures), and fails below the 90% line floor in `packages/devhost-ui/justfile`.
- A line counts as covered if any of the three runs executed it. Only lines are merged because Bun and V8 count functions and branches differently.
- Raise the floor when coverage rises; lower it only with an explicit reason. Preserve `.cache/coverage/` for standalone `just ui coverage` after `just ui test` or `just ui check`.

## Chromium browser tests (`browser-test.config.ts`)

- Two test families run in real Chromium via `just ui test-browser [path]` (`@alexgorbatchev/bun-browser-test`):
  1. Every hook test (`src/**/hooks/__tests__/*.test.ts`), because hooks listen to the page, hit-test, measure layout, and observe media queries.
  2. Any `*.browser.test.ts` file whose module queries or mutates the DOM. Build real elements; never fake `document`, elements, or browser globals in `bun test`.
- `bunfig.toml` excludes `hooks/__tests__/` and `*.browser.test.ts` from `bun test` automatically so new browser tests require no registration. They import from `@alexgorbatchev/bun-browser-test/runtime`, `@alexgorbatchev/bun-browser-test/browser`, `@testing-library/react`, and `test-support/setupBrowserTests`.
- Hook tests fail on any `console.error` (such as React state updates outside `act`); fix test timing instead of silencing console output.
- `bun-browser-test` puts lazily imported modules in chunks that can reach tens of megabytes, so on a busy machine loading one can outlast Testing Library's 1-second query budget. A test that renders a component with a lazy import awaits the same `import()` before rendering (`ConfigEditorPanel.browser.test.ts`) instead of raising query timeouts; the component still runs its own import.
- Driving real browser input:
  - Viewport is reset to 1024 × 768 in `test-support/setupBrowserTests.ts`. `test-support/hostPageUtils.ts` pins elements at explicit rectangles for exact layout and hit testing.
  - Drive hooks with real input via `userEvent` from `@alexgorbatchev/bun-browser-test/browser` (and `wheelElement` from `test-support/wheelElement.ts`) inside `await act(async () => ...)`.
  - Trigger window events through their real causes: wheel on a scrollable page for `scroll`, `page.viewport()` for `resize` (restore 1024 × 768 afterward), click inside `addHostFrame()` for `blur`.
  - Verify event cancellation via outcomes (a cancelled click does not move focus; a listener added after the hook reads `defaultPrevented`). Dispatch synthetic events only for inputs no user action produces (e.g., page-script document dispatch), and document why in the test.
  - Switch system color scheme via `cdp()` and await the media query's `change` event inside `act`; record navigations via the Navigation API (`location.assign` is non-configurable); spy on `navigator.clipboard.writeText` (headless Chromium blocks clipboard writes on unfocused pages).
  - Use `ControlOrMeta` for cross-platform shortcuts (Meta on macOS) in stories and browser tests.

## Storybook play tests (`just ui test-stories`)

- Storybook 11 uses `storybook-react-rsbuild` (`rsbuild.config.ts`) with `@tailwindcss/postcss`. Preserve lazy mounting, abort/disposal behavior, original browser assertions, and lookup budgets; never substitute warmed stories, private imports, or longer waits.
- `just ui test-stories` runs through Bun and Playwright with command-scoped `NODE_ENV=development` (native TanStack event clients/panels become no-ops under `NODE_ENV=test`).
- `preview.beforeAll` sets a shared 5-second budget for Testing Library async queries/assertions; wait on observable readiness and popover visibility without sleeps, retries, or per-story timeout overrides.
- Storybook discovers stories in both `src/**` and `scripts/**`, and clears only the devhost settings storage namespace between stories.
- Mocks and mounting:
  - `test-support/createMockWebSocket.ts` is the sole `WebSocket` mock shared by stories and hook tests; hook tests install it via `test-support/installMockWebSocket.ts` and mock HTTP via `test-support/installMockFetch.ts`. Like a real socket, it delivers buffered messages between `close()` and the close event.
  - `.storybook/withDevhostMock.tsx` selects mocks by story `parameters` (`designOverview`, `serviceRecovery`, `worktreeRecovery`, `configEditor`). Add stack factories to `src/devtools/components/stories/fixtures.ts` and parameters instead of story-level mock decorators (which run inside the meta decorator and get overwritten).
  - `renderDevtools()` returns an unmount function. Stories mounting the full production app register that root with `.storybook/setupInjectedDevtoolsStory.ts` so `beforeEach` disposes it outside React's commit. Mount from `InjectedMountScene` after the control-plane decorator is ready and toggle via owner methods in event handlers; never unmount in a React effect cleanup (removing only the host leaves page-level listeners active and triggers React's synchronous-unmount error).
- Shadow-root interaction caveats:
  - `shared/components/stories/helpers.tsx` builds story shadow trees identically to production (`data-devhost-devtools` host + unmarked mount node): `renderDevtoolsInStoryShadowRoot` for trees supplying their own `DevtoolsTopLayer`, `renderInDevtoolsStoryShadowRoot` for single components in normal flow.
  - `resolveDevtoolsPortalContainer` uses the enclosing annotation layer or finds the devtools root by ID (throwing if missing); any story rendering `HighlightOverlay` or page selection must render a `DevtoolsTopLayer` in the same tree, even outside a shadow root.
  - Direct `userEvent` calls do not share key state: hold and release modifiers through one `userEvent.setup()` session.
  - Testing Library `user-event` tracks value via a document-level `focus` listener that sees the shadow host instead of an inner input, so typing into React-controlled inputs inside a shadow root mutates the DOM value without firing `onChange`. Assert DOM value there and cover controlled-input `onChange` in document-rendered stories.
  - Assert paint order with native hit testing (`expectDevtoolsSurfaceOnTop`), never z-index values. Ordinary controls outside a host modal are inert; annotation stories must click real controls while the modal stays open (including nested/shadow-root dialogs) and verify target state and cleanup.

## Owned browser environments and native tab capture

- Any test launching Chromium passes `createOwnedBrowserEnvironment(runDirectoryPath)` from root `test-support/` as the browser's `env`, never as the launching process's `env` (Playwright resolves its browsers through the real `HOME`). It provides a run-local `HOME` containing `Downloads` (Chromium cancels downloads if missing) and OS `TMPDIR` via `node:os.tmpdir()` (long checkout paths crash Chromium). The native Vue host also gets a run-local `HOME` for its instance registry and devtools state.
- Native tab capture acceptance (`*.native.test.ts`, `test-support/nativeTabCapture/`) launches Chromium with `--disable-gpu`: captured frames are YUV video with shared chroma, and software capture converts identically across Linux and macOS whereas macOS GPU capture shifts thin annotation strokes beyond color tolerance.

## Third-party native fixtures and upstream workarounds

- **TanStack Table**: pin `@tanstack/table-core` to the exact version used by `@tanstack/react-table` so table devtools peers share types and runtime; update both together.
- **TanStack Form**: reports state to devtools on a 300 ms throttle that unmount does not cancel, and Form devtools list any form whose report arrives. Stories modifying and unmounting a form must wait for the Form pane to show the final state first (`TanStackNativeCleanup`) so a late throttled report cannot re-list an unmounted form.
- **TanStack Query**: panels animate via `solid-transition-group` (0.2.3/0.3.0), which removes a closed panel only on `transitionend`; closing a panel before its opening slide begins leaves it stuck with both `tsqd-panel-transition-enter-*` and `-exit-*`. The Query adapter treats `.tsqd-main-panel.tsqd-panel-transition-exit-active` as closed and never clicks inside it. Stories wait for `waitForQueryPanelToBeOpen` before closing (`QueryClosedBeforeItsPanelSlidesIn`, `QueryReopensWhileItsPanelSlidesOut`).
- **Jotai**: Storybook-only host fixture. Root `patches/jotai-devtools@0.15.1.patch` removes only the unconditional tree-shaking deprecation notice (confirmed on recommended integrations in [jotai-devtools#188](https://github.com/jotaijs/jotai-devtools/discussions/188)) that `.storybook/stories.pw.ts` fails on; native rendering and production guards stay intact. Recheck when upgrading Jotai and drop the patch once upstream stops emitting it.
- **Vue 9 native host**: starts real Vue DevTools 9.0.0-beta.1 / Vite 8.3.3 hosts (repo Vite is 8.4.1) with owned Chromium profiles. Reusable exact dependencies and lockfile live under `.cache/test-dependencies/vue-native-host/`; each fixture creates a unique `devhost-vue-*` dir under `os.tmpdir()`, links that install, pins every devframe package (including optional `@devframes/agentic`) to devhost-ui's `devframe` version, and keeps its own explicit `.vite` `cacheDir` (the copied host has no `package.json`, and sharing `.vite` across hosts breaks authorization). Close Chromium, terminate and join the Vite process group, then remove the fixture directory. In Playwright `waitForFunction`, never call `readVueEntry()` (throwing aborts polling immediately); use `waitForNativeVueEntry(page)` or read `readContext().docks.entries`.
- **Redux native extension**: runs real app-core inspector, Toolkit, Zustand middleware, and checksum-pinned extension 3.2.10 (cached in `.cache/test-dependencies/redux-native-extension-3.2.10/`) in unique `devhost-redux-*` dirs under `os.tmpdir()`. Fixture bundler runs in its own Bun process (`unzip` required on `PATH`). Close browsers/servers before cleanup. `ReduxDevtoolsMonitor` passes Emotion a `compat` cache under Emotion's default key so development Emotion does not log SSR warnings on upstream `:first-child`/`:nth-child` selectors (which `.storybook/stories.pw.ts` fails on) while preserving upstream class names. Public registration is `@alexgorbatchev/devhost-ui/redux` internally and `/__devhost__/redux.js` externally (not a published SDK).
