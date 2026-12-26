# Standalone status pages (`packages/devhost-ui/src/statusPages/`)

Local contributor rules for every built-in standalone page rendered by `devhost`. Inherit package commands and boundaries from `../../AGENTS.md`.

## Ownership and architecture

- `src/statusPages/` owns every built-in page: 404, recovery, unavailable backend, running-stack directory, file listing, Markdown, preview gallery, and live agent activity.
- Build all built-in pages as React views composed from `@alexgorbatchev/shadcn`; never add hand-written HTML page templates or inline page behavior.
- Its document stylesheet (`statusPages.css`) is separate from the injected Shadow DOM stylesheet (`src/devtools/shared/devtools.css`). Keep design token values in `packages/design/`.
- When importing an optional `@alexgorbatchev/shadcn` entry point, import its `@alexgorbatchev/shadcn/sources/<entry>.css` list in `statusPages.css` (or `agentActivity.css` for agent activity); missing lists leave components unstyled without error.

## Bundling and security boundaries

- `apps/devhost/scripts/buildStatusPages.ts` bundles the `status-pages` export into ignored `apps/devhost/dist/statuspage/` for compile-time embedding by `apps/devhost/src/statuspage.rs`.
- Embed JavaScript in the document so pages need no app, control-asset route, or CDN. The managed proxy serves its 404 stylesheet beside the page; other pages inline the same stylesheet. All pages share the tracked system-theme script `apps/devhost/assets/statuspage/theme.js`.
- **Live agent activity exception:** `agent-activity` and `agentActivity.css` build into a separate bundle inlined only into `statuspage::render_agent_activity`, keeping the assistant-ui `Thread` out of 404/recovery documents. Its `Thread` is read-only, so `agentActivity.css` hides the composer. Transcript content belongs only on `AgentActivityPage` served at `controlOrigin` (`127.0.0.1:<port>`), never in the injected toolbar UI.
- Preserve self-contained assets, abortable recovery requests, and the escaped server-rendered fallback. Service data must never become trusted script or HTML.

## Layout, Markdown, and testing conventions

- **Markdown:** Uses `react-markdown`, `remark-frontmatter`, and `remark-gfm` with raw HTML disabled and default safe URL handling. Leading YAML front matter (parsed with `yaml`) renders via `renderFrontMatter.ts` as a GitHub-style table of text-only keys and values, falling back to a YAML code block if not a valid mapping. Keep the upstream `github-markdown.css` and `LICENSE.github-markdown-css` beside `statusPages.css`.
- **Page frame & insets:** Put the `page-frame` utility on the outermost element of every page so it fills the viewport and scrolls clear of the injected toolbar (`useStatusPageToolbarInset` writes toolbar height to `body` on status pages only).
- **Paths & logs:** Render file paths with `PathText` (wraps between folders, not inside names). Failure log views open at the newest line and follow it via `useFollowLatest`, with height bounded in `lh` so lines are never clipped at the edge.
- **Coverage:** Keep behavior coverage in component stories, hook tests, and Rust integration tests, including Caddy route independence, file navigation, remembered Markdown source view, and narrow-screen contrast.
