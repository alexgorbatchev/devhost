# devhost app contributor notes

Local rules for the `devhost` Rust CLI app in `apps/devhost/`.

## Subsystem instructions

Load the owning nested `AGENTS.md` before modifying or debugging its subsystem:

- `src/caddy/AGENTS.md` — Managed Caddy lifecycle, `config.toml`/`applied.json`, `routes.lock`, `cdnCache`, `proxyLocalOrigin`, restart generations, stack ownership, zombie cleanup, CA trust, and Caddy output screening
- `src/daemon/AGENTS.md` — Shared on-demand supervisor daemon (`devhost _daemon`), IPC security, `stack_id` decoupling, `devhost start --detach`, and `stack restart` / `restart` upgrades
- `src/services/AGENTS.md` — Service supervision, `devhost serve` command mode, restarts, hot reload & `InputWatch`, partial stacks/`[groups]`, worktrees, containment & sockets, and idle timeout
- `src/devtools/AGENTS.md` — Control server guards, config editor writes, WebSocket lifecycle, resource streams, source-checkout rebuilds, native Codex/Claude chat, and live agent activity
- `tests/AGENTS.md` — Rust test isolation, port reservation, `TMPDIR`/`run_git`, `BASH_ENV`, `launch_shell.rs`, `fork` binary isolation, timers, and macOS HTTPS health fixtures

## Documentation policy

- Always update public docs under `packages/docs/src/content/docs/` in the same change whenever changing CLI usage, manifest behavior, injected environment variables, routing, logging, devtools, limitations, or failure modes (`packages/docs/AGENTS.md` defines page ownership).
- After every behavior change, review the docs and `README.md` for inaccurate statements and fix them.
- `README.md` is the sales flyer, not documentation: keep it short (hook, one-line benefits, brief manifest/output peek, versionless install command, links into docs) and omit generic sections (How it works, Options & flags, Setup). Ask the user before adding a feature or section; correcting, tightening, or removing text needs no approval. Root `README.md` is a symlink to `apps/devhost/README.md`—edit here.
- Update `AGENTS.md`, `RELEASE.md` (for tag/packaging/release changes), and `packages/devhost-ui/AGENTS.md` + `src/devtools/` (for devtools rule changes) in the same change.
- When the manifest contract changes, update `devhost.example.toml` and `skills/devhost/SKILL.md` (and its references).
- Update `skills/devhost/SKILL.md` and its `last_modified` in the same change as any change to a command, argument, option, alias, type, default, env var, output, exit code, or side effect (`tests/cli.rs` checks frontmatter and `devhost skill` output). Write it affirmatively for operators (keep contributor rules in `AGENTS.md`); keep `SKILL.md` and its references free of negative wording (`do not`, `don't`, `never`, `must not`, `should not`, `avoid`, `refrain`)—state what to do or what `devhost` does/rejects.
- **CRITICAL:** `packages/docs/sync.ts` regenerates the public manifest reference from `devhost.example.toml`, and `just docs check` validates every `README.md` link into the site. Validate `packages/docs` after editing either file, and update `packages/docs/src/home/` when home-page features or messages change.

## Rust CLI and development workflow

The Cargo crate lives directly in `apps/devhost/` (`Cargo.toml`, `Cargo.lock`, `rust-toolchain.toml`, `src/`, `tests/`, `vendor/`, `licenses/`). Run `just setup` on a fresh checkout. Run, build, test, lint, and coverage recipes refresh ignored embedded browser assets under `dist/devtools/` and `dist/statuspage/` before Cargo embeds them; direct Cargo commands require those assets to already exist.

- **Run from source:** `just devhost run <args>` (human) or `just devhost run-ai <args>` (`AGENT=1`), also forwarded from root `just cli` and `just run-ai`. Both stamp compile-time `DEVHOST_BUILD_SOURCE_DIRECTORY` (for standalone debug builds, set it with `just devhost build`). Runtime `DEVHOST_DEV_SOURCE_DIR` takes precedence; a missing stamped checkout warns and serves embedded assets (`docs/internal/references/on-demand-assets-dev-loop.md`).
- **Build & compile:** `just devhost build` (debug), `just devhost build-release [--target <triple>] [--cross]` (release profile: opt-level 3, thin LTO, 1 codegen unit, stripped debug, unwind; stamps `metadata.json`, clears source stamp, rejects mismatched tags, remaps paths), `just devhost compile` (also copies into `bin/devhost`).
- **Release archives:** `just devhost build-release-artifacts [--targets=...] [--output=<new dir>]` builds `darwin-arm64`, `linux-x64`, `linux-arm64`, `linux-x64-musl`, and `linux-arm64-musl` with licenses, SHA-256 checksums, and provenance (Linux GNU uses `cargo-zigbuild` glibc 2.28 baseline; musl must be static; macOS archive built on macOS with verified system libs, min OS, and ad-hoc signature; never overwrites existing output dirs). See `RELEASE.md`.
- **Dev override (`just dev-bootstrap`):** From repo root, `just dev-bootstrap [/path/to/dotfiles]` (default `~/.dotfiles`) rebuilds the bundle and compiles `target/release/devhost` with `DEVHOST_BUILD_VERSION="999.0.0-dev--<release>+<short SHA>"` and `DEVHOST_BUILD_SOURCE_DIRECTORY`, then registers it via `dotfiles tool dev use devhost`. Return to managed releases with `dotfiles tool dev off devhost`.
- **Checks & coverage:** `just devhost check` (formatting, strict Clippy `-D warnings`, script tests, Rust tests), `just devhost coverage` (90% first-party line/function coverage, excluding integration tests from denominator; uses line-table debug info in a separate target), `just devhost test <args>`, `just devhost test-affected <base>`. Format first-party Rust via root `just fix` (`cargo fmt --package devhost`, preserving `vendor/`).
- **Recovery & standalone page previews:** `just devhost demo-recovery` starts `demos/recovery/devhost.toml` (times out after 10s). With a source checkout, root-routed domains expose `/__devhost__/pages/` using the real 404, recovery, backend-unavailable, and file renderers (`demos/pages/files/`; read-only snapshots rejecting mutations; absent outside dev mode; restart stack after editing templates/styles). Verify visual changes with `agent-snip image diff` / `crop` at matching viewport and theme.
- **Asset bundling (`scripts/buildDevtoolsBundle.ts`):** Emits ignored `dist/devtools/` (static `devtools.js`, lazy chunks, WOFF2 fonts, `redux.js`, `redux-monitor.js`, `redux-monitor.css`, and `.gz` files) and `dist/statuspage/`. Production builds define `process.env.NODE_ENV="production"` and prune obsolete artifacts; source-mode sets `DEVHOST_DEVTOOLS_DEVELOPMENT=1` and retains old hashed chunks for active tabs. Resolve browser entries through `@alexgorbatchev/devhost-ui` public exports and preserve the full emitted output graph.

## Release workflow and done policy

- **Release:** Follow `RELEASE.md`. Push a `v*` tag matching `metadata.json`; `.github/workflows/publish.yml` attaches the five `.tar.gz` archives to the GitHub Release.
- **Done:** Required docs updated (`packages/docs`, `AGENTS.md`, `RELEASE.md`, `devhost.example.toml`, `skills/devhost/SKILL.md`), `README.md` reviewed, required checks passing, temporary processes stopped, and `just devhost compile` run whenever the shipped executable or user-visible behavior changes. Release work is done only after the remote tag, publish workflow result, and GitHub Release state are confirmed. Report work as incomplete with the exact blocker if any required check, packaging step, or doc update is skipped or failed.

## Internal app layout

- `Cargo.toml`, `Cargo.lock`, `rust-toolchain.toml` — crate manifest, lockfile, pinned toolchain
- `bin/`, `target/`, `dist/` — ignored outputs (`bin/devhost`, `target/release/devhost`, `dist/{devtools,statuspage}/`)
- `assets/statuspage/theme.js` — tracked shared theme script embedded by `src/statuspage.rs`
- `src/main.rs`, `src/cli.rs`, `src/serve_cli.rs`, `src/completion.rs` — CLI entrypoint, `clap` definitions, `cli-command-kit` help, completions
- `src/cliout.rs` — human and agent (`AGENT=1`) output formatting
- `src/manifest/`, `src/manifest.rs`, `src/config.rs` — manifest discovery/validation/defaults and shared machine `config.toml`
- `src/files/`, `src/files.rs` — confined static serving and safe GFM rendering
- `src/services/`, `src/daemon/`, `src/caddy/`, `src/procid.rs`, `src/devtools/`, `src/statuspage.rs` — core runtime subsystems (see **Subsystem instructions**)
- `src/launchd.rs` — macOS-only transient launchd jobs that start the shared supervisor and `caddy start` outside the calling process tree (property list rendering, environment and open file limit carry-over, stale job cleanup)
- `src/remote/` — remote preview relay transport (vendored `vendor/makiko`) and enrollment. Keep every WebSocket message well below Chisel's 512 KiB read limit (exceeding it closes the entire session and all open preview requests). Time request headers from their first byte (`header_timeout.rs`), because Hyper's own header timer also closes idle keep-alive connections. Make channels past `RELAYED_CONNECTIONS_MAX` wait for a slot; a declined channel becomes a gateway `502`. Raising that limit also raises the worker's open file limit.
- `tests/` — native integration and behavioral test suites (`tests/AGENTS.md`)
- `scripts/buildDevtoolsBundle.ts` — embedded browser asset builder
- Root `skills/devhost/` — the single copy of the distributed `devhost` skill (`name: devhost`, installed via `npx skills add alexgorbatchev/devhost --skill devhost`)

## Manifest configuration and casing rules

- **MANDATORY `camelCase` rule:** Every key across the entire TOML manifest (top-level tables and nested keys: `idleTimeout`, `externalToolbars`, `bindHost`, `httpPort`, `httpsPort`, `adminAddress`, `defaultAction`, `injectPort`, `dependsOn`, `primary`, `managed`, `restartServices`, etc.) must use `camelCase`. Never introduce `kebab-case`, `snake_case`, or mixed casing. Keep `src/manifest/` allowed-keys lists, structs, and `serde` renames strictly aligned.
- **Host normalization:** Normalize `host` strings and arrays into one ordered list. Keep one process, port, and document injection server per service; claim/clean each hostname independently; publish all service routes in one Caddy reload and restore the whole group on failure. Use the first hostname for single-value service references and metadata.
- **Ports & health templates:** Resolve all service ports before evaluating health URL templates. Timing-only health tables inherit TCP readiness on fixed or auto ports; explicit probes keep their kind and timing across port retries and reloads. Build direct HTTP URLs from connectable bind addresses, validate resolved targets as loopback HTTP/HTTPS, and keep explicit numeric TCP targets fixed.

## Logging and CLI output rules

- Route every diagnostic line through `cliout::ServiceOutput` (`info`, `warn`, `error`, `log_to`, `service_line`, `failure`), rendering `[label] LEVEL message` or `[label:PID] LEVEL message`. Keep filesystem paths absolute internally and apply shared home-path formatting on output. Keep machine-readable command lists and certificate bytes free of diagnostic formatting.
- `clippy.toml` bans `print!`, `println!`, `eprint!`, `eprintln!`, `dbg!`, `std::io::stdout`, and `std::io::stderr` outside `src/cliout.rs`, except with an `#[expect]` + reason for data output (help, completions, command results), daemon-client relayed stack bytes, or test diagnostics.
- **Labels & PIDs:** Use service name for service URLs/health/restarts/failures/shutdown; manifest `name` for stack-wide events; `caddy` for Caddy output (`src/caddy/output.rs`); `devhost` for everything else. Include PID when a line concerns one process (service output, detached start, agent restart, stack stop, signalled process).
- **Levels & streams:** `INFO` (progress) and `WARN` (worked-around problem) go to stdout; `ERROR` (failure), failure hints, failed detached startup log tails, failed Caddy diagnostics, and manifest warnings (which can print during data commands like `service list`) go to stderr. Service stdout -> `INFO`/stdout, service stderr -> `ERROR`/stderr; Caddy lines keep Caddy's level.
- **Human vs agent formatting:** Human mode aligns tag/level columns (reserving 7-digit PID width) and colors TTY output (palette excludes reds/oranges/yellows/greens; respects `NO_COLOR` and `TERM=dumb`; foreground daemon stacks inherit `StoredLaunchSpec.color`; replacements and log files stay uncolored). Human restart results use stack/status/URL-or-reason columns. Agent mode (`AGENT=1`) uses single spaces, no padding, no color, and full error lines. Never wrap lines; browser log records keep raw lines and labels.
- **Failures & lifecycle logs:** End failing commands with `ServiceOutput::failure` (wrap in `Failure` in `src/lib.rs`/`src/main.rs` for human summary + hint) and warnings with `warn`—never hand-write prefixes. Shutdown names the received signal first, logs each managed service's stop and verified cleanup once, then logs `Stack stopped.` only after service and routing cleanup succeed. Startup health errors retain the checked target and hints, explain health termination before signalling foreground services, and report a detected TCP loopback mismatch once per attempt while continuing checks.

## Boundaries

- **Devtools UI & status pages:** Injected UI source lives in `packages/devhost-ui/` (follow `packages/devhost-ui/AGENTS.md` and `src/devtools/AGENTS.md`). Render every built-in page through React views in `packages/devhost-ui/src/statusPages/` (`packages/devhost-ui/src/statusPages/AGENTS.md`)—never add hand-written HTML templates or inline behavior. Keep Rust embedding and UI export contracts in sync.
- **Shared tooling:** Root `package.json`, `oxfmt.config.ts`, and `oxlint.config.ts` own shared TypeScript lint/format tooling; never add workspace-local copies unless genuinely diverging.
