# localhost-domains

Monorepo root for the `devhost` Rust CLI app, the injected devtools UI package, and the public Astro docs site.

## Shared commands

- Install all workspaces when `node_modules/` is missing: `bun install`
- Prepare workspace dependencies and embedded bundles: `just setup`
- Ensure Playwright Chromium is available for Storybook workflows: `just ui install-browser`
- Check the full repo: `just check`
- Format the repo (`bun fmt`, `oxfmt` for Astro, and first-party Rust via `just devhost fmt`): `just fix`
- Run every workspace test suite: `just test`
- Run `devhost` from source in the current directory: `just run-ai <args>` (agent output) or `just cli <args>` (human output); both record this checkout for live devtools assets (`DEVHOST_DEV_SOURCE_DIR` overrides at runtime; missing checkout warns and falls back to embedded assets; release builds omit the stamp)
- Check `devhost` Rust CLI and scripts: `just devhost check`; enforce 90% first-party line/function coverage: `just devhost coverage`; Rust tests only: `just devhost test` (or `just devhost test-affected <base>`)
- Build `devhost`: `just devhost build` (debug), `just devhost build-release` (optimized release at `apps/devhost/target/release/devhost`), `just devhost compile` (build + copy to `apps/devhost/bin/devhost`); `apps/devhost/metadata.json` and release tags must agree
- Package unpublished release archives: `just devhost build-release-artifacts --targets=linux-x64` (omit filter for all five targets; see `apps/devhost/RELEASE.md`) or dispatch `CI` with `candidates=true`
- Build and register a protected `~/.dotfiles` development override (`999.0.0-dev--<release>+<short git SHA>` with this checkout as source): `just dev-bootstrap [dotfiles_dir]` (see `apps/devhost/AGENTS.md` for returning to managed releases)
- Refresh embedded devtools and status-page bundles: `just devhost build-devtools-bundle`
- Check shared design tokens: `just design check`; regenerate `packages/design/tokens.css` after editing `packages/design/src/constants.ts`: `just design write-tokens`; open references: `just design devtools|docs|system`
- Check injected devtools UI: `just ui check`; visual glossary capture/validation (needs FFmpeg + Chromium): `just ui glossary [CODE...]` and `just ui glossary-check`
- Check/run docs site and guide media: `just docs check`, `just docs` (or `just docs run`), `just docs media` (downloads pinned videos), `just docs publish-media` (uploads reviewed videos to `media` release; requires `gh` write access)
- Demo and guide recordings (see `packages/devhost-ui/scripts/demo/AGENTS.md` and `docs/internal/references/demo-recording.md`): `just demo record [scene]`, `just demo promo [path]`, `just demo audio`, `just demo test`, `just demo guides [slug]`, `just demo guide-film <slug>`, `just demo audio-guides [slug] [retake]`
- Root devhost stack: start with `just run`, stop with `just cli stop`. While running, browse `https://devhost-design.localhost/`, `https://devhost-glossary.localhost/`, `https://devhost-archify.localhost/` (rebuild diagrams via `ARCHIFY_CLI=/path/to/archify/bin/archify.mjs just archify build`; see `docs/internal/architecture/index.md`), and standalone page previews at `/__devhost__/pages/` on a root-routed development domain (requires a source checkout). Preview timeout/recovery pages with `just devhost demo-recovery`.

## Workspace map

Load the owning nested `AGENTS.md` before changing files in its subtree:

- `apps/devhost/` — Rust CLI app; follow `apps/devhost/AGENTS.md` (and its subsystem `apps/devhost/src/{caddy,daemon,services,devtools}/AGENTS.md` and `apps/devhost/tests/AGENTS.md`)
- `skills/devhost/` — distributed operator skill; follow the skill rules in `apps/devhost/AGENTS.md` and run `just devhost check` after edits
- `packages/design/` — shared `--dh-*` design tokens and design references; follow `packages/design/AGENTS.md`
- `packages/devhost-ui/` — injected browser UI, status pages, and demo scripts; follow `packages/devhost-ui/AGENTS.md`
- `packages/docs/` — public Astro docs site; follow `packages/docs/AGENTS.md`
- `packages/playground/` — local dev/recording harness; follow `packages/playground/AGENTS.md`
- `docs/` — repository and internal documentation; follow `docs/AGENTS.md` and `docs/internal/AGENTS.md`

## Documentation policy

- Always keep `AGENTS.md`, deploy/release runbooks (`apps/devhost/RELEASE.md`), and contributor docs current in the same change whenever workflow, policy, validation, or behavior changes.
- Always update public docs under `packages/docs/src/content/docs/` in the same change for every user-visible feature or behavior change, putting each fact in the one page that owns it (`packages/docs/AGENTS.md`).
- After every behavior change, review the docs and `README.md` for statements made inaccurate and correct each one.
- Whenever a change adds or alters a user-visible feature, update its row in the "Demo coverage" table of `docs/internal/references/demo-recording.md` in the same change (`demo-update` skill in `.agents/skills/` covers changing films).
- `README.md` is a short sales flyer, not documentation; root `README.md` is a symlink to `apps/devhost/README.md` (edit the target, not the symlink). Ask the user before adding a feature or section to it; correcting, tightening, or removing text needs no approval (`apps/devhost/AGENTS.md`).
- Public docs sources live in `apps/devhost/devhost.example.toml`, `packages/docs/src/content/docs/**`, `packages/docs/src/pages/index.astro`, and `packages/docs/src/home/**`; never hand-edit generated docs outputs.
- Repository-local skills live under `.agents/skills/` (`<skill-name>/SKILL.md`).

## Shared gotchas

- **Manifests & hostnames:** Development manifests use short host labels; machine config `domainSuffix` (default `.localhost`) and `[remote].domainSuffix` supply routing (`--local` forces local; stop/start affected stacks after changing routing). Root `.envrc` adds `apps/devhost/bin` to `PATH` and loads ignored `.envrc.local`.
- **Shared lint/format:** Root `package.json`, `oxfmt.config.ts`, and `oxlint.config.ts` own shared `@alexgorbatchev/typescript-ai-policy` rules, applied by the built-in `bun fmt` and `bun lint` (there is no `oxlint` package; `oxfmt` stays only to format `.astro` files, which `bun fmt` skips, and `just check` and `just fix` run it on them). `just check` runs `typescript-ai-policy check` first (excluding `packages/playground/**`), then delegates to package checks. Keep workspace `justfile` recipes package-local without duplicating shared lint/format unless diverging.
- **Type checking:** UI and design packages type check with `bun check --no-script`; workspaces pin `typescript` 6.x only for Astro and Storybook JS compiler APIs, and `ts-unused` bundles TS 7. List required `@types` explicitly in `tsconfig.json` `types`.
- **Root `justfile` conventions:** Every nested `justfile` must have a root `mod` entry in the same change. Keep root recipes for `run`, `cli`, `run-ai`, `test`, and repo-wide tasks—invoke package recipes as `just <workspace> <recipe>` without adding extra forwarding recipes. `just check` and `just test` run `test-support/runTests.test.sh` and `just playground-frontend check/test` (even though `packages/playground/**` is excluded from root lint/format).
- **Diagrams & UX flows:** The `archify` service serves `docs/internal/architecture/` via `packages/devhost-ui/scripts/architecture/` (tested in `just ui check`). Keep JSON specs, generated HTML, index, and `just archify build` synchronized; generated HTML in `docs/internal/architecture/` and `docs/internal/ux-flows/` is excluded from formatting (wireframes and Markdown stay formatted); receipts and `.archify/` stay ignored.
- **Demo media & `media` release:** Before modifying recording scripts or films, load `packages/devhost-ui/scripts/demo/AGENTS.md` and `docs/internal/references/demo-recording.md`. Keep `packages/devhost-ui/scripts/demo/promo/` out of root `workspaces`. Track WebP posters, VTT captions, `promo-preview.webp`, and `packages/docs/src/promoDemo.html`; never commit `*.mp4` (`packages/docs/demo-media.json` pins SHA-256 assets on the non-version `media` GitHub release—never mark it "Latest" or give it a `v` tag). CI installs FFmpeg for publication tests.
- **Package validation summary:**
  - `just devhost check` rebuilds embedded assets, then runs `fmt-check`, strict Clippy (`-D warnings`), script tests, and Rust tests; `just devhost coverage` enforces 90% first-party line/function coverage.
  - `just ui check` runs TypeScript/`ts-unused`, glossary checks, `bun test`, Bun browser tests (`bun-browser-test`), and Storybook play tests (`NODE_ENV=development`), then merges line coverage against the 90% floor (`just ui coverage`). `just ui storybook` is manual only.
  - `just design check` fails if `packages/design/tokens.css` is stale relative to `src/constants.ts`.
  - `just docs check` runs `just docs media`, `bun test`, content sync, pinned-video verification, `astro check`, `astro build`, and link checks. `just docs run` binds `0.0.0.0` and allows all hosts—treat as broadly reachable while running.
- **Embedded bundles, lockfiles, and patches:** `apps/devhost/dist/{devtools,statuspage}/` are ignored compile-time artifacts; regenerate via `just devhost build-devtools-bundle`, `check`, or `build`. Keep one root `bun.lock` and set the Bun version solely in root `package.json` `packageManager` (CI/docs/publish read `bun-version-file: package.json`). Root `postinstall` runs `just ui install-browser` without `--force`. Versioned dependency patches live in `patches/`. Contrast regressions share `test-support/readContrastRatio.ts` (assert minimum contrast ratios, not fixed token values).

## Shipping

- **CI:** `.github/workflows/ci.yml` runs `just check` and native Rust matrix checks (`linux-x64`, `linux-arm64`, `darwin-arm64`, `darwin-x64`) on pushes to `main` and PRs. Rust is pinned in `apps/devhost/rust-toolchain.toml`; `linux-x64` also checks MSRV `1.98.1` and 90% coverage (`just devhost coverage`). Caddy (`v2.11.9`) and Chisel (`v1.13.1`) are SHA-256 verified and cached. Repository variable `SELF_HOSTED_LINUX_ENABLED=true` routes trusted pushes/same-repo PRs/manual `check` runs to `self-hosted,linux,x64,linux-ci` (fork PRs stay hosted). Manual dispatch supports `selfHosted=true` (pilot `check`) and `candidates=true` (unpublished native archives on Linux x64/ARM64 and macOS ARM64).
- **CLI release:** Push a `v*` tag matching `apps/devhost/metadata.json`. Follow `apps/devhost/RELEASE.md` and `.github/workflows/publish.yml`. The final Go release (`v0.0.20`) is preserved at the `golang` tag.
- **Docs deploy:** Triggered by a CLI release (`.github/workflows/publish.yml` -> `.github/workflows/docs.yml`), building from the release tag to GitHub Pages. Pushes to `main` do not deploy; manual workflow runs can deploy `main` (including unreleased docs) or a `v*` tag, never a correction branch.
- **macOS HTTPS health fixture:** Hosted CI uses `test-support/macosHealthTrust.sh prepare` on disposable VMs; local macOS tests require an explicit fixture (`docs/internal/references/macos-https-health-fixture.md`).

## Shared boundaries

- **Always:** Visual glossary codes (e.g. `P03`) map to `packages/devhost-ui/glossary/site/entries.js` and `captures.mjs`. In the same commit as any interface change, run `just ui glossary CODE...`, inspect the new pictures, and update the text. Add entries/captures for new parts; for removed parts, delete entry/capture/media and add the code to `retired`—never renumber or reuse a code.
- **Always:** Run `just check` after changing workspace manifests, scripts, CI, or directory layout.
- **Always:** Address all lint issues before the end of the turn.
- **Always:** Resolve every finding of `ts-unused` (`just ui check`), including `[INFO]` findings ("Used only in tests") which do not fail the command—read its output. Delete dead code end to end (including unread server payloads); move test-only declarations into tests; move types used only by tests and fixtures into sibling `__tests__/helpers.ts` (lint forbids types in fixture files); make real uses explicit when the analyzer misses them (e.g. object spreads).
- **Always:** Update affected `AGENTS.md` files and user/contributor docs in the same change when shared commands, validation, deploy, release, or contributor policies change.
- **Always:** Design runtime state, ports, temp files, control channels, editor/plugin integrations, and cleanup for multiple concurrent `devhost` instances.
- **Always:** Use root `just fix` for formatting rather than ad-hoc formatter invocations.
- **Done:** Claim completion only after required docs are updated, required checks for the affected scope pass, and temporary validation servers/processes are stopped. If a required step was skipped, failed, or remains blocked, report the work as incomplete and name the exact gap.
- **Ask first:** Adding a new workspace, changing cross-workspace dependency topology, or changing the publish/release flow.
- **Never:** Disable lint rules unless explicitly authorized by the user.
- **Never:** Add tests that only lock static CSS, class names, theme token values, or raw stylesheet text (generated freshness checks like `packages/design/tokens.css` are allowed). Test behavior, accessibility, and observable interactions.
- **Never:** Build or release `devhost` from the repo root with ad-hoc Cargo commands; use `apps/devhost/justfile`, root recipes, and `apps/devhost/RELEASE.md`.
- **Never:** Start local docs or Storybook dev servers proactively; temporary servers started for validation or recording must be stopped before ending the turn.
- **Temporary test files:** Test recipes run through `test-support/runTests.sh`, exporting a unique physical `/tmp/dht.XXXXXX` (`/private/tmp/dht.XXXXXX` on macOS) as `TMPDIR` so Chromium sockets stay short and path comparisons match. Fixtures own cleanup; reusable native-test dependencies belong in `.cache/test-dependencies/`; demo recordings stay in `.tmp/demos/`. See `docs/internal/references/test-artifacts.md`.
