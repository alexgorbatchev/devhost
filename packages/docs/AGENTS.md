# devhost docs site

Public Astro + Starlight docs workspace for `devhost`, published to GitHub Pages under `/devhost`.

## Commands

- Open the docs site design reference in the default browser: `just design docs`
- Sync the generated manifest reference and favicon: `just docs sync`
- Check every link on the built site, and every link to it: `just docs check-links` (after `just docs build`)
- Start the local docs server: `just docs` (or `just docs run`)
- Check package-local validations: `just docs check`
- Build instructions in `development/building.md` start with `just setup`; `devhost` execution and validation recipes refresh generated browser assets before compilation. Document `just devhost build` for debug executables, `just devhost build-release` for versioned optimized binaries, `just devhost compile` to copy to `apps/devhost/bin/devhost`, and `just devhost build-release-artifacts` for versioned release archives.
- `just devhost run` and `run-ai` record their checkout for live devtools assets; release builds clear that source stamp. Document override precedence and missing-checkout fallback in `development/building.md`.
- Build the static site: `just docs build`
- Preview the production build: `just docs preview`
- Refresh all guide videos: `just demo guides`; refresh one: `just demo guides <guide-slug>`. See `../../docs/internal/references/demo-recording.md` for recording prerequisites.
- Download the pinned guide videos this checkout lacks: `just docs media`
- Upload reviewed guide videos to the `media` release and pin them: `just docs publish-media`

## Local conventions

- `src/pages/index.astro` is the home page, a standalone Astro page outside Starlight. Its sections are in `src/home/sections/`, its styles in `src/home/styles/`, and its behavior in one directory per interaction under `src/home/`: logic that needs no DOM in its own tested module, and a `start*.ts` that binds it to `data-*` attributes. It adds no UI framework, takes colors and radii from the `--dh-*` tokens, and shares the docs theme choice through the `starlight-theme` storage key. Without JavaScript the page still shows every section, and reduced motion turns off every transition and animation.
- The home page simulates devhost in the browser: the stack playground, its log lines and rejection messages, the crash page, and the annotation chat. Keep that wording and behavior the same as the real CLI and devtools; when a shown message changes in `apps/devhost/` or `packages/devhost-ui/`, change it in `src/home/` too. `src/home/__tests__/startHomePage.test.ts` builds the page and drives it in Chromium, including contrast in both themes and narrow screens.
- The README opens with a silent, looping animated WebP of the promo, because GitHub removes a video from a README. The home page shows the promo's player from `src/promoDemo.html`. A promo render writes that player block together with `public/demos/promo.{mp4,webp,vtt}` and the README's `public/demos/promo-preview.webp`, which the README loads from `main` on raw.githubusercontent.com. Commit the block, poster, captions, preview, and pin together, and never without the pin: the page would name a video the build cannot fetch.
- `apps/devhost/devhost.example.toml` is the source of truth for the manifest reference page.
- Site layout, all under `src/content/docs/`: `start/` (concepts and first steps), `guides/` (task guides that each open with a film), `stacks/` (stack behavior without a film: hot reload, recovery, worktrees), `integrations/` (one page per third-party devtools integration), `reference/` (complete contracts: CLI, terminal output, control API, chat API, selection plugins, and the generated manifest reference), and `development/` (building and releasing devhost). `astro.config.mjs` lists every page in an explicit sidebar grouped by topic, not by directory; add a new page there, or the link check reports it as a page no link reaches.
- Only pages with a film go under `guides/`: `src/__tests__/guideDemos.test.ts` requires every `guides/*.md` to open with its `guide-demo` block and counts them. Keep guide slugs stable, because the films, `demo-media.json`, and `packages/devhost-ui/scripts/demo/guide/narration.json` are keyed by them.
- Open each page with the concrete outcome its reader can achieve before introducing mechanisms. Preserve guide video blocks first, then orient the reader in prose; reference and contributor pages explain their practical use rather than adding marketing claims. Use portable single-label service hosts in project examples; machine configuration owns local and remote suffixes.
- Write each fact once, in the page that owns it, and link to it from elsewhere. Revise the paragraph that covers a behavior instead of appending a new one. Guides lead with the smallest working example, then options, then limits; reference pages use tables. Keep implementation internals, test coverage, and styling descriptions out of public pages; contributor material belongs in `../../docs/internal/`.
- Use sentence-case headings, lowercase `devhost` in prose, bold for UI labels exactly as shown, and Starlight asides (`:::note`, `:::tip`, `:::caution`) in content pages. GitHub alert syntax (`> [!NOTE]`) does not render on this site.
- Keep the anchors that `apps/devhost/README.md`, `apps/devhost/devhost.example.toml`, and `skills/devhost/` link to; when a heading changes, update those links in the same change.
- Every guide starts with a native video player, and its poster is the frame its recording marked, or else the frame at the end of the film's first step; the home page's promo poster is its end card. Keep controls, inline playback, and `preload="none"`; use full HTTPS URLs under `https://alexgorbatchev.github.io/devhost/demos/` for its MP4, WebP poster, and English VTT captions. The recorder replaces only the `guide-demo` block and updates the `public/demos/` assets. Guide prose remains usable by agents without watching videos.
- `public/demos/` tracks each guide's poster and captions. Its `*.mp4` files are ignored: `demo-media.json` pins every video by name, release asset, SHA-256, and size, and the files are assets of the `media` GitHub release, each named after its content and never replaced. `demoMedia.ts` and `src/demoMedia/` download, check, and publish them. Never commit a video, and never hand-edit a pin except to delete the entry of a removed guide.
- `src/content/docs/development/**/*.md` is the source of truth for the Development section, which documents how devhost itself is built and released. Keep `development/release-pipeline.md` and its diagram in step with `.github/workflows/publish.yml` and `.github/workflows/docs.yml`.
- The release workflow runs the full repository checks and 90% Rust coverage gate before building binaries and deploying this site; it installs FFmpeg and unzip alongside Chromium, pinned Caddy, and pinned Chisel for those checks. Keep these prerequisites aligned with hosted CI.
- Shared macOS HTTPS health tests require an explicitly trusted fixture; hosted CI provisions its unique test CA on disposable runners. Keep that prerequisite in `development/building.md` and link `docs/internal/references/macos-https-health-fixture.md` rather than suggesting implicit changes to contributor trust stores.
- `sync.ts` only regenerates `src/content/docs/reference/devhost-example.md` from the manifest reference, and the ignored `public/favicon.svg` (the site title's `dh` mark) from the design tokens.
- `checkLinks.ts` and `src/siteLinks/` serve the built site under `/devhost` with linkinator and fail on an internal link, heading anchor, or asset that does not resolve, on a built page that no link reaches, and on a link to the site from `apps/devhost/README.md`, `apps/devhost/devhost.example.toml`, or `skills/devhost/` that misses its page or heading. Links to other sites are not checked.
- `../design/references/docs.html` (`just design docs`) is the visual design reference for the docs site. Match its tokens, layout, and state treatments when changing docs styling, and update it in the same change when the design intentionally diverges.
- Site styling lives in `src/styles/devhostTokens.css` (docs type scale and the Starlight `--sl-*` mapping), `src/styles/devhostChrome.css` (header, search, sidebar, table of contents, pagination), and `src/styles/devhostContent.css` (Markdown content, asides, code frames, diagrams). `src/starlight/SiteTitle.astro` overrides Starlight's `SiteTitle`.
- Colors, radii, and markers come from `@alexgorbatchev/devhost-design` (`tokens.css` in Starlight `customCss`); `src/styles/devhostTokens.css` only adds the docs type scale and the Starlight `--sl-*` mapping. Code block syntax colors come from `src/theme/createDevhostCodeTheme.ts` with palettes derived from `DESIGN_TOKENS`.
- Mermaid diagrams render as inline SVG themed by `MERMAID_RENDER_OPTIONS` in `src/theme/constants.ts` through `--dh-*` custom properties, so they follow the theme select; `src/markdown/rehypeWrapMermaidDiagrams.ts` wraps each one in a horizontally scrollable figure at its natural width. A diagram narrower than the column is centered. The renderer loads `src/styles/docsFontTheme.css` (the `css` option in `MERMAID_RENDER_OPTIONS`) so Mermaid measures text in the docs font, and `htmlLabels` is off so flowchart labels are SVG text: an HTML label is clipped to its measured size and gets each line break twice in the built page. Prefer a top-down flowchart for a process, since it fits the column; a sequence diagram with more than three participants scrolls sideways.

## Local gotchas

- This workspace uses the repo-root `bun.lock`. Do not add a package-local lockfile.
- Shared `bun fmt` / `bun lint` enforcement (plus `oxfmt` for `.astro` files) runs from the repo root, not from this workspace `check` recipe.
- `just docs check` downloads the pinned guide videos, then runs `bun test`, content sync, the check that the videos on disk are the pinned ones, `astro check`, `astro build`, and the link check. `just docs run`, `test`, and `build` download the videos first too, so they need network access until the videos are on disk.
- `just docs check` fails while a video in `public/demos/` differs from its pin or has none. After `just demo guides`, publish the render with `just docs publish-media`, or delete the file and run `just docs media` to return to the published video.
- The style tests render real CSS in Playwright Chromium to verify prose link indicators and search shortcuts. Chromium is installed by root `bun install`; use `just ui install-browser` if its cached binary is missing.
- `just docs test`, Astro build/check, and link checks run through the root `test-support/runTests.sh`, which exports the physical temporary path and also contains Node's temporary compile cache. Create fixtures and link-check staging directories directly beneath `os.tmpdir()` and remove each owned directory in teardown, including failed browser startup; close browsers before removing their profiles. Do not create persistent `.tmp/docs-*` parents in the checkout.
- Prose link underlines use opaque `--dh-accent` because their text matches surrounding prose. Keep search shortcut text opaque and use `--dh-input-line` for form-control boundaries.
- `just docs run`, `just docs start`, and `just docs preview` bind the Astro server to `0.0.0.0` so the site is reachable from outside the current environment.
- `astro.config.mjs` allows all dev/preview hosts for this workspace; treat the docs server as broadly reachable while it is running.
- The site is deployed by a CLI release, not by a push to `main`: `.github/workflows/publish.yml` calls `.github/workflows/docs.yml` after it created the release, and the docs are built from the release tag. Docs on `main` describe unreleased behavior until then. The `github-pages` environment must allow deployments from `v*` tags as well as `main`.
- The site ships from GitHub Pages at `/devhost`, so content uses relative links instead of root-relative `/...` paths. Pages build as directories: link a sibling page as `../slug/` and another section as `../../section/slug/`; `./slug/` resolves under the current page and 404s.
- `src/content/docs/reference/devhost-example.md` is a generated output; edit `apps/devhost/devhost.example.toml` instead. Do not add `src/content/docs/index.*`: it would compete with the home page for the site root.
- Do not add docs tests that read `astro.config.mjs` or other configuration text, or that snapshot whole static CSS files or literal font/theme declarations; test generated output and the built site instead.
- The public devtools asset/configuration contract lives in `src/content/docs/reference/control-api.md`: static production scripts, lazy JavaScript chunks, and fonts are cached by content version; instance configuration is uncached. Keep that page aligned with the Rust server and browser entry.
- Astro caches rendered Markdown in `node_modules/.astro/data-store.json` and only invalidates it when `astro.config.mjs` itself changes. After editing a module the config imports (rehype plugins, Mermaid or code theme constants), delete that file before `just docs build`, or the build reuses stale content.
- Starlight ships its CSS inside `@layer`, so the unlayered stylesheets override it without `!important`. They target Starlight 0.38 markup (for example `.sidebar-content .top-level`, `starlight-toc`, `site-search`); recheck the site visually after Starlight upgrades.

## Boundaries

- Always: update this file, the repo-root `AGENTS.md`, and `.github/workflows/docs.yml` when the docs build or publish workflow changes.
- Always: edit `src/pages/index.astro` and `src/home/` for the home page, `apps/devhost/devhost.example.toml` for the manifest reference, and the pages under `src/content/docs/` for everything else.
- Never: hand-edit `src/content/docs/reference/devhost-example.md`; it is generated by `sync.ts`.
- Done: only claim docs work complete after required docs/AGENTS updates are done and `just docs check` passes.
- Ask first: changing the GitHub Pages base path, replacing Astro/Starlight, or introducing another published docs workspace.

## References

- `package.json`
- `astro.config.mjs`
- `sync.ts`
- `demoMedia.ts`
- `demo-media.json`
- `../design/references/docs.html`
- `src/content.config.ts`
- `src/styles/`
- `src/theme/constants.ts`
- `../design/AGENTS.md`
- `.github/workflows/docs.yml`
- `apps/devhost/README.md`
- `apps/devhost/devhost.example.toml`
- `src/content/docs/`
