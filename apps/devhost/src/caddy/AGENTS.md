# Managed Caddy subsystem (`apps/devhost/src/caddy/`)

Local contributor rules for managed Caddy lifecycle, routing, claims, stack ownership, CA trust, and Caddy output screening. Inherit build, test, and documentation rules from `../../AGENTS.md`.

Before changing Caddyfile rendering, `applied.json`, `routes.lock`, `cdnCache`, `proxyLocalOrigin`, restart generations, stack records, zombie cleanup, CA trust, or output screening, load [Managed Caddy lifecycle and routing contracts](../../../../docs/internal/references/managed-caddy-lifecycle.md).

## Core invariants

- **Machine-only settings:** Listener settings (`adminAddress`, `bindHost`, `http`, `httpPort`, `httpsPort`) and `cdnCache` come strictly from machine `config.toml` (`src/config.rs`), never manifests or route registrations. Defaults: `bindHost = "0.0.0.0"`, `http = false`, `cdnCache = false`, loopback admin/service bind.
- **`applied.json` authority:** Route updates render for `<state>/caddy/applied.json` and reload its admin address. Only `caddy::routes::apply_managed_settings` or a managed Caddy start writes `applied.json`; `stop` deletes it. Without `applied.json`, record/render without reloading and skip stack-directory sync.
- **Locking & atomic state:** Hold `routes.lock` for every route mutation and settings change, never twice in one call chain. Write host/port claims via scratch file + hard link; replace route registrations via rename so lock-free readers always see whole files. Startup stale cleanup never reloads.
- **Last-route preservation:** Removing the last route must keep that Caddy instance's `adminAddress`, `bindHost`, and ports; shutdown must not reset to defaults or reload another instance (`tests/caddy_stop.rs`, `tests/caddy_lifecycle.rs`).
- **`CDN-Cache-Control`:** Open every rendered site block (per-host, fallback, stack directory) with site-level `caddy::files::cdn_cache_directives(settings)` outside any `handle`/`route`. Keep WebSocket upgrade coverage in `tests/caddy_lifecycle.rs` and new site coverage in `tests/stack_commands/lifecycle.rs`. Note: `remote::proxy::error` sets `CDN-Cache-Control: no-store` unconditionally regardless of `cdnCache`.
- **`proxyLocalOrigin`:** Scope translation and Origin validation (including duplicate headers) to the selected service's app traffic only—document hop keeps public `Host` and translates `Origin`; asset/WebSocket hops translate both.
- **Restart generations:** Bump `src/caddy/generation.rs` only when runtime policy requires a fresh Caddy process; keep proof bound to PID + start identity, write only after healthy start, and preserve downgrade checks under `routes.lock` (`tests/caddy_generation.rs`).
- **OS rendering:** `cfg!(target_os = "macos")` omits `default_bind` for explicit `127.0.0.1`; align test fixtures with the host OS.

## Ownership, trust, and output

- **Stack ownership:** Register stacks with `caddy::stacks::register_stack` before claiming hosts/ports and unregister last. Check live owners via `procid::is_record_owner_alive` (PID + `ownerStartIdentity`), never bare PID. Other modules read owners through `caddy::stacks::read_live_stack_owners`. Match stacks by `paths::manifest_identity` (resolving symlinks); keep `devhost stop --worktrees` repo lookup on the named path.
- **Zombie cleanup:** Share one fresh `caddy::routes::ZombieCleanup` per startup/reload claim pass; confirm exit (recognizing unreaped OS zombies) before reclaiming or logging `Stopped zombie PID ...`. Registered live owners always beat `killZombies`.
- **Local CA trust:** Keep `skip_install_trust` in the managed Caddyfile and handle trust once in the foreground via `src/caddy/trust.rs` with `SUDO_PROMPT` carrying the `caddy` prefix; warn in agent/non-TTY mode (`tests/root_certificate.rs`).
- **macOS start:** `caddy start` runs as a transient launchd job (`start_job`, `src/launchd.rs`), never as a child of devhost, so the server it leaves never descends from the devhost command; `tests/launchd_lifetime.rs` covers it.
- **Logs & output screening:** Rotate runtime logs in `caddy.runtime.log`; redirect `caddy start` stdout/stderr to per-instance `caddy.{stdout,stderr}.log`. Route Caddy output through `ServiceOutput` with the `caddy` label (`src/caddy/output.rs`) and screen noise on success; suppress successful reload chatter except under `devhost start --debug` or `devhost caddy ...`.
