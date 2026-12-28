# devhost UI package

Local React workspace for the injected `devhost` browser UI, standalone status pages, and demo/architecture scripts, exercised through Bun, `bun-browser-test`, and Storybook.

## Subtree instructions and references

Load the owning guide before editing or debugging its area:

- `src/statusPages/AGENTS.md` — Built-in 404, recovery, directory, file/Markdown, preview gallery, and live agent-activity pages
- `src/devtools/AGENTS.md` — Shadow DOM styling isolation, theme tokens, feature organization, annotation/React Highlight, and cross-feature intent
- `src/devtools/features/AGENTS.md` — Feature encapsulation, shared-component boundaries, and host DOM / Vue / Redux integration rules
- `src/devtools/features/agentChat/AGENTS.md` — Native agent chat, assistant-ui slots/scroll, store scoping, panel placement, and tab capture
- `src/devtools/features/configEditor/AGENTS.md` — CodeMirror 6 TOML editor chunk, versioned saves, and shadow-root typing rules
- `scripts/demo/AGENTS.md` & [Refreshing the devhost demo](../../docs/internal/references/demo-recording.md) — Promo/guide recordings, HyperFrames, ElevenLabs narration, and media publishing
- [UI testing, coverage, and third-party browser fixtures](../../docs/internal/references/ui-testing-and-fixtures.md) — Unified coverage merge, Chromium browser-test input rules, Storybook mock/mount patterns, `createOwnedBrowserEnvironment`, native tab capture, and TanStack/Jotai/Vue/Redux fixture invariants
- [External devtools internals](../../docs/internal/references/external-devtools-internals.md) — Host-mounted launcher aggregation and upstream library contracts

## Commands

- Package validation (TypeScript, `ts-unused`, glossary check, all tests, 90% coverage gate): `just ui check`
- Unit, Chromium browser, and Storybook play tests (each writing coverage under `.cache/coverage/`): `just ui test`
- Chromium hook and `*.browser.test.ts` tests (`bun-browser-test`): `just ui test-browser [path]`
- Storybook play tests (`NODE_ENV=development`, Bun + Playwright): `just ui test-stories [pattern]`
- Merged line coverage of the last `just ui test` (90% floor): `just ui coverage`
- Interactive Storybook server (manual inspection only): `just ui storybook`
- Visual glossary capture and check: `just ui glossary [CODE...]` (`--check` reports outdated media; `--accept CODE` marks unchanged pictures; `just ui glossary-check` needs no browser and runs in `just ui check`)
- Demo & guide recordings (see `scripts/demo/AGENTS.md`): `just demo record|promo|audio|test|guides|guide-film|audio-guides`
- Open devtools design reference (from repo root): `just design devtools`

## Local conventions

- **Visual glossary:** Codes like `P03` refer to `glossary/site/entries.js` (`glossary/captures.mjs` maps sources). In the same commit as an interface change, run `just ui glossary CODE...` (on Linux, from the fixture project in `glossary/demo/`), review the pictures, and update text. Add entries/captures for new parts; retire removed parts in `retired` without renumbering/reusing codes. Never edit files listed in `glossary/tool.json` (updates replace them)—keep colors/title font in `glossary/site/theme.css` and capture rules in `glossary/captures.mjs`. Commit `glossary/seen.json`, `glossary/site/screens.js`, and `glossary/site/screens/` with new pictures.
- **Public exports:** Keep injected UI source under `src/devtools/` and re-export public entrypoints via `package.json` `exports`. Consumers must import `@alexgorbatchev/devhost-ui`, `@alexgorbatchev/devhost-ui/main`, or (internal-only) `@alexgorbatchev/devhost-ui/redux`, never deep source paths.
- **Unused code & fixture types:** `just ui check` runs `ts-unused` over `src/` and `scripts/` (and type-checks `test-support/`, including `.tsx`). Resolve every `[INFO]` finding per root `AGENTS.md`. Shared lint forbids type declarations in fixture files (`no-local-type-declarations-in-fixture-files`), so put test/fixture-only types in sibling `__tests__/helpers.ts` (e.g., `IStartingStackState` in `scripts/demo/__tests__/helpers.ts`).
- **Keyboard shortcuts:** Render button keyboard hints via `Button`'s `shortcut` prop (keeps hints outside the accessible button name); use `Kbd` directly only for standalone hints.
- **Architecture diagram server (`scripts/architecture/`):** Serves `../../docs/internal/architecture/` via Bun (tested in ordinary `bun test`). Render index frontmatter as an escaped metadata bullet list, preserve Markdown separators, and never expose source `.json` specs or local verification receipts.
- **Design reference:** Match tokens, layout, and states in `../design/references/devtools.html` (`just design devtools`), and update it in the same change when intentionally diverging.

## Local gotchas

- **Tailwind `@alexgorbatchev/shadcn` sources:** Tailwind discovers shadcn classes via `@alexgorbatchev/shadcn/sources/core.css` plus `sources/<entry>.css` for each optional entry point. Whenever a bundle imports another entry point, import its source list in that bundle's stylesheet (`src/devtools/shared/devtools.css`, `src/statusPages/statusPages.css`, or `src/statusPages/agentActivity.css`)—otherwise components render unstyled without error.
- **Rust embedded bundles:** `apps/devhost/dist/{devtools,statuspage}/` are ignored compile-time artifacts; rebuild with `just devhost build-devtools-bundle`, `check`, or `compile` instead of committing them. Shared `oxfmt`/`oxlint` run from the repo root, not `just ui check`.
- **Config loading & control API:** The browser entry awaits uncached `/__devhost__/config.json` before rendering (keep instance data out of the static bundle). Every health message carries current `config`; `useServiceHealth` updates the injected config via `updateInjectedConfig` only when changed. Control requests are token-free, preserve session IDs/instance routing, and require `content-type: application/json` for bodies (415 otherwise). Load the heavy native chat `Thread` through its React lazy boundary while keeping page-selection listeners synchronous.
- **Browser tests, Storybook & native fixtures:** Always read [UI testing, coverage, and third-party browser fixtures](../../docs/internal/references/ui-testing-and-fixtures.md) before changing browser/hook tests, Storybook setup, or third-party integrations. Key rules:
  - Name DOM-touching unit tests `*.browser.test.ts` (and keep hook tests under `hooks/__tests__/`) so they run in Chromium via `browser-test.config.ts`—never fake DOM globals in `bun test`.
  - Keep `NODE_ENV=development` for `just ui test-stories` (native TanStack clients are no-ops under `NODE_ENV=test`).
  - Pass `createOwnedBrowserEnvironment(runDir)` from root `test-support/` as Chromium's `env` (never the launcher process's `env`); use `--disable-gpu` for `*.native.test.ts` tab capture and `ControlOrMeta` for platform shortcuts.
  - All test recipes run under `test-support/runTests.sh`; fixtures still own teardown, and `.cache/coverage/` must stay intact for `just ui coverage`.
  - Keep `@tanstack/table-core` paired with `@tanstack/react-table`, honor TanStack Form's 300 ms unmount throttle and Query's `solid-transition-group` exit class, maintain `patches/jotai-devtools@0.15.1.patch` while upstream emits the deprecation notice, keep Vue 9 fixture `.vite` `cacheDir` per-fixture (and wait with `waitForNativeVueEntry`), and keep `ReduxDevtoolsMonitor`'s Emotion `compat` cache + separate `redux-monitor.css` document isolation.

## Boundaries

- **Always:** Update `apps/devhost/scripts/buildDevtoolsBundle.ts` (and Rust embedding) whenever the devtools entrypoint, generated asset contract, or package export shape changes.
- **Ask first:** Publishing this package outside the monorepo or changing its package name.
- **Never:** Make consumers import `src/devtools/*` directly when a package export expresses the boundary.
