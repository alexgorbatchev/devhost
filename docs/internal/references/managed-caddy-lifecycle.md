---
created_on: 2026-12-26 05:23
last_modified: 2026-12-29 17:40
status: current
---

# Managed Caddy lifecycle and routing contracts

Maintained internal reference for `apps/devhost/src/caddy/`. Covers shared listener configuration, atomic claims and route locking, `CDN-Cache-Control` handling, `proxyLocalOrigin`, restart generations, stack ownership, zombie cleanup, CA trust, and Caddy output screening.

## Listener settings and `applied.json`

- Shared Caddy listeners (`adminAddress`, `bindHost`, `http`, `httpPort`, `httpsPort`) come only from the machine config file read by `src/config.rs` (`config.toml` in `DEVHOST_CONFIG_DIR`, `XDG_CONFIG_HOME/devhost`, or `~/.config/devhost`). Manifests reject a `[caddy]` table, and route registrations carry no listener settings.
- Managed Caddy defaults to `bindHost = "0.0.0.0"` (all IPv4/IPv6 interfaces) with `http = false`; admin and service bind defaults remain on loopback.
- Route changes render the Caddyfile for the target OS (`cfg!(target_os = "macos")` omits `default_bind` for explicit `127.0.0.1`). Keep test fixtures aligned with the host target OS; literal OS behavior belongs only in rendering tests.
- `<state>/caddy/applied.json` records the settings Caddy currently runs:
  - Route changes render for `applied.json` and reload through its admin address.
  - Only `caddy::routes::apply_managed_settings` (stack startup and a saved config file) or a managed Caddy start changes `applied.json`; `stop` removes it.
  - Without `applied.json`, no managed Caddy for that state directory is running: route changes record and render without reloading, and stack directory sync does nothing. Reloading without a record would reach whatever Caddy answers on the default admin address; the next start renders every route for its own settings.
- `devhost caddy stop` and `devhost caddy trust` read the running settings and check for a running Caddy without creating the state directory, rendering configuration, or checking the stack directory hostname; only a start or a stack does those. They still take an existing `routes.lock` and refuse a newer restart generation.
- Removing the last route must retain that Caddy instance's `adminAddress`, `bindHost`, and HTTP/HTTPS ports. Shutdown must not reset to default listeners or reload another instance. Keep regressions in `tests/caddy_stop.rs` and `tests/caddy_lifecycle.rs`, and exercise the real recording workflow when changing this lifecycle.

## Locking and atomic claims

- Every route mutation and settings change holds the `routes.lock` file lock in the Caddy state directory so concurrent stacks never render with different settings. Never take `routes.lock` twice in one call chain.
- A running stack waits on `routes.lock` in its own thread so a stop cannot reach its services while waiting: once ready, a stack re-applies `config.toml` only when the file changed after startup read it, never as a routine check.
- Other stacks scan host claims, fixed-port claims, and route registrations without holding `routes.lock`, so each file must appear whole:
  - Claims are written to a scratch file and hard-linked into place (failing if the claim already exists).
  - Route registrations are replaced atomically through rename.
- Startup stale cleanup performs no reload.

## `CDN-Cache-Control` (`cdnCache`)

- Every site devhost renders opens with `caddy::files::cdn_cache_directives(settings)`: per-host sites (`render_site_block`), route-not-found sites in the main Caddyfile (`append_fallback`), and stack directory sites (`write_stack_directory_site`).
- While `[caddy] cdnCache` is `false` (the default), devhost emits two site-level directives outside any `handle` or `route`:
  1. `header CDN-Cache-Control no-store` — sets the field before any handler runs, so Caddy error responses (`502` for a stopped app, `error 404`, `handle_errors` routes) carry it.
  2. `header >CDN-Cache-Control no-store` — sets it again as the response is written, replacing any value the proxied application sent instead of appending a second header.
- With `cdnCache = true`, nothing is rendered and an application's own value passes through. No browser-facing `Cache-Control` changes with this setting. The switch exists only in machine config (no manifest key, env var, or CLI flag).
- `cdnCache` is part of `CaddySettings` and `applied.json`, so a saved change re-renders every registered host and reloads once without bumping the restart generation.
- An `applied.json` without `cdnCache` comes from an older devhost that rendered no header: it reads as the default, and `apply_managed_settings` re-renders every site once instead of treating equal settings as applied (`AppliedCaddySettings::rendered_by_current_devhost`). A site file an older devhost writes afterward lacks the header until a current devhost renders it.
- Because the deferred `>CDN-Cache-Control` header operation wraps WebSocket handshakes, keep the upgrade case in `tests/caddy_lifecycle.rs` when changing the directive form, and add every new site block's responses to `tests/caddy_lifecycle.rs` and `tests/stack_commands/lifecycle.rs`.
- Errors the relay connector answers itself (`remote::proxy::error`) never reach Caddy, so that function sets `CDN-Cache-Control: no-store` unconditionally regardless of `cdnCache` (a cached `404` for a stopped stack would outlive the stack's start).

## `proxyLocalOrigin`

- Keep `proxyLocalOrigin` translation and Origin rejection scoped to the selected service's Caddy handlers.
- The document hop retains the public `Host` for forwarding metadata while translating `Origin` to the app address; asset and WebSocket hops translate both `Host` and `Origin`.
- Apply `proxyLocalOrigin` translation only to app traffic (not recovery or control traffic).
- Preserve the option and assigned address across aliases, restarts, and route rollback.
- Validate the incoming public `Origin` before translation, including duplicate header values.

## Restart generations

- Bump the restart generation in `src/caddy/generation.rs` when a changed runtime policy requires a fresh Caddy process; ordinary reloadable changes keep the generation.
- Keep restart proof bound to PID and process start identity, write it only after a healthy start, and preserve downgrade checks under `routes.lock`.
- Cover new restart requirements with native Caddy regression tests (`tests/caddy_generation.rs`).

## Stack registration, ownership, and zombie cleanup

- Every stack registers itself with `caddy::stacks::register_stack` before claiming any host or port, and unregisters last during cleanup, so `devhost stop` and `devhost stack list` know about a stack holding no hostname or port.
- Stack registration atomically checks root and included manifest ownership under the shared stack-record filesystem lock. Preserve loaded input files through validation and reserve new inputs before reload mutations; retain previous inputs on failure and release removed inputs only after success. Registered live owners take precedence over `killZombies` recovery.
- A stack record, hostname claim, fixed-port claim, or route registration identifies its owner by PID and start identity (`ownerStartIdentity` from `src/procid.rs`).
- Always decide whether an owner is still running with `procid::is_record_owner_alive`, never by PID alone (PIDs are reused and the answer determines which process `killZombies` and `devhost stop` signal). A legacy record without an identity is checked by PID.
- `src/caddy/` owns the record formats; other modules read owners through `caddy::stacks::read_live_stack_owners` and never parse record files directly.
- A stack records its manifest path as named, so every command looking up a stack by manifest (`start --detach`, `stop`, `stack restart`, `stack find`) compares `paths::manifest_identity` of both paths (resolving symlinks); never compare recorded paths directly.
- `devhost stop --worktrees` resolves each manifest's Git repository from its path as named (including the selected one), so a manifest symlinked from another repository keeps scope in its own repository.
- Startup and reload share one fresh `caddy::routes::ZombieCleanup` per claim pass across fixed ports, hosts, and route registrations. It caches success/failure per PID and start identity and confirms process exit before reclaiming a claim or logging `Stopped zombie PID ...`. Exit confirmation treats an unreaped OS zombie as exited (the old parent may not reap it). Keep real-process and failure regressions in `src/caddy/routes.rs` and `tests/stack_commands/`.

## Local CA trust

- Devhost owns local CA trust. The managed Caddyfile sets `skip_install_trust`; otherwise Caddy attempts to install an untrusted root on every configuration load, invoking `sudo` from the background process on every reload where nobody can answer it.
- After starting Caddy, devhost checks the root with `src/caddy/trust.rs` and runs `caddy trust` once in the foreground with `SUDO_PROMPT` carrying the `caddy` prefix.
- When it cannot prompt (agent mode or no terminal) or installation fails, devhost warns instead; a stack joining an already-running Caddy warns once.
- Keep trust and adapt regressions in `src/caddy/trust.rs` and `tests/root_certificate.rs`.

## Caddy logs and output screening

- Generated managed Caddyfiles retain runtime logs in `caddy.runtime.log` using Caddy's native rotating file writer.
- Capture `caddy start` stdout/stderr in per-instance `caddy.stdout.log` and `caddy.stderr.log`, replaced on each start, so inherited background handles never leak into the terminal or keep command-output pipes open. Surface only the current startup's runtime diagnostics.
- On macOS `run_background_command` never runs `caddy start` as a child: `start_job` (`src/caddy.rs`) runs it as a transient launchd job through `launchd::run_to_exit` (label `local.devhost.caddy.<16 hex>`, property list under `<caddy>/launchd/`, the same settings, environment and open file limit as the supervisor's job in [the daemon reference](daemon-and-detached-lifecycle.md)), so the `caddy run` server it leaves behind never descends from the devhost command; a program that ran that command can SIGKILL every recorded descendant when it ends. The job's stdout and stderr are the truncated `caddy.stdout.log` and `caddy.stderr.log`. devhost waits up to 60 s for `caddy start` to exit, keeps Caddy's own pingback readiness, then boots the job out; the server survives because of `AbandonProcessGroup`. launchd records an exit code for a normal exit only, so an exit by signal is reported as `SIGKILL`. Start and stop both remove stale Caddy jobs left by a crash.
- Route displayed Caddy lifecycle, setup, and reload output through `ServiceOutput`. Lines Caddy writes use the `caddy` label via `src/caddy/output.rs`; devhost's own messages about Caddy use the `devhost` label. Caddy functions accept the `ServiceOutput` they report to; register `caddy` in each layout that can display Caddy output.
- Screen Caddy output before showing it: after a successful command show only warnings, errors, and unrecognized lines; after a failure show the rest too. Lines devhost reports itself or that no user setting changes belong in the screened list in `src/caddy/output.rs` with the reason each is omitted. Replace known cases with a devhost message explaining what it means rather than showing raw contextless Caddy lines.
- Do not print successful Caddy reload chatter during default `devhost start` runs; surface successful reload output only for `devhost start --debug` or explicit `devhost caddy ...` commands. Surface Caddy output on failure.
- Known failures provide a summary and recovery command; human admin-availability errors omit raw transport details, which remain available in agent mode.
