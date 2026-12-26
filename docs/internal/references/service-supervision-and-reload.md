---
created_on: 2026-12-26 05:23
last_modified: 2026-12-26 15:30
status: current
---

# Service supervision, hot reload, worktrees, and containment

Maintained internal reference for `apps/devhost/src/services/`. Covers command-mode `devhost serve`, single-service and full-stack restarts, manifest hot reload and `InputWatch`, partial stacks and groups, worktree switching, route-first startup/recovery, and cross-platform process containment.

See also: [Auto-Shutdown Idle Timeout](auto-shutdown-timeout.md) and [Multi-Service File Watching & Hotkey Restarts](multi-service-watching-and-hotkey-restarts.md).

## Command-mode `devhost serve`

- Uses the stack supervisor without a manifest.
- Keep port discovery scoped to the contained command process tree, verify HTTP before routing, and reconcile late or closed listeners through the normal route transaction.
- Session names combine an inferred app name and a random ID; reserve DNS label space for port and machine suffixes.
- Preserve issued short aliases on their original port and retain port-qualified hostnames as other ports close.
- Detached startup waits for the first HTTP route; command exit ends the session.
- Keep session list/info/stop controls and restart identity synchronized with public docs and `skills/devhost/SKILL.md`.

## Route-first startup, foreground exits, and restarts

- Register selected routes before launching children. Serve standalone startup/recovery documents for root routes, aliases, and path routes independently of toolbar enablement; retain service launch/health failures and logs for explicit recovery.
- Keep documents pending until health and routing succeed, preserve the original browser URL, and never launch a browser.
- Recovery control requests keep the public `Origin` and pass the same `crossOriginProtection` as control requests; their `Host` is the service's, so the route-host rule does not apply. Assets and WebSockets keep their direct routes.
- Shutdown signals must cancel startup health waits; retain the in-flight child in runtime ownership for centralized shutdown progress and verified cleanup.
- Foreground exits: for manifest stacks, during foreground startup and after detached readiness, keep the supervisor, sibling services, routes, and devtools alive after foreground service exits (including startup crashes and successful exits). Retain exit code and logs for web UI recovery, reporting a signaled process as `128` plus its signal number (`readProcessExitCode`). Shutdown remains explicit or driven by idle timeout.
- Failed restart attempts must reset pending state and remain retryable.
- Single-service restart:
  - Retains assigned automatic ports and reports collisions with the **Restart Stack** recovery action.
  - Publishes recovery only after replacement health and route refresh succeed.
  - Shares route configuration between startup and restart; updates document backends without replacing their listeners.
  - Failed route updates restore prior registrations and configuration, stop the unrouted replacement, preserve retryable recovery, and report rollback failures.
  - Protect runtime manifest snapshots from concurrent health reads during auto-port retries.
- Full-stack restart:
  - Uses the last accepted manifest, refreshes managed automatic ports, stops all managed services before relaunching them with rebuilt port templates/environments, retains selected worktrees and control/document listeners, and remains retryable after launch/routing failure.
  - Fixed ports and external processes stay unchanged.
  - Signal only owned listener processes during cleanup; an unrelated listener taking over a stopped service's port must neither be killed nor prevent stack recovery.

## Manifest hot reload and `InputWatch`

- Manifest hot reload owns service changes and include-glob membership. Validate the whole candidate before any mutation; every setting reloads, so there is no reload boundary.
- After routing accepts a reload, the stack-wide control server takes updated devtools settings through `UpdateSettings`; document servers check `ShouldInject` per request; `idleWatch` restarts on an `idleTimeout` change.
- Serialize reloads, restarts, and worktree refresh/switch operations.
- Preserve compatible automatic ports and saved checkout selections; compare effective injected environments, restart dependents and affected repository groups, and restore prior services/routes on failure.
- Track live routes and claims for shutdown instead of capturing startup lists. Keep replacement health pending until routing accepts it.
- Keep signal handling live while reload work runs. Cancel lifecycle health polling and start/status commands on shutdown, join reload work before final cleanup, and skip restoration launches during shutdown.
- Filter manifest events by tracked files and include membership before debouncing. Preserve recovery blocks for every unaffected service, including services outside Git.
- Reuse known repository identity when an inactive configured checkout has disappeared, then validate the selected checkout's configuration and service directories.
- Polling fallback (`InputWatch` in `src/services/watch.rs`):
  - macOS FSEvents can report saves seconds late or drop them without a rescan notice under load. `InputWatch` therefore also compares a snapshot of its inputs (each file's inode, size, modification time, include matches, and watched directories) every two seconds.
  - The baseline snapshot is taken when `poll` hands the reload out, before the reload reads the files, so a save made during the read triggers another reload while a late event for an already-handed-out change starts no second reload. Preserve both properties (`manifest_watch_reloads_changes_the_watcher_never_reports_exactly_once`).
- Root manifest removal (`RootManifestWatch` in `src/services/stack/runtime.rs`):
  - The runtime loop checks `ResolvedManifest.manifest_path`, the original root, every 100 ms. It is separate from `InputWatch`, which follows the selected checkout's manifest and may not cover the root.
  - 20 consecutive missing checks (`NotFound` or `NotADirectory` only) log the reason and take the same graceful path as the idle timeout. Reloads wait while the file is missing, so a delete-then-write save logs no rejection.
  - Daemon lifecycle services whose `cwd` is gone skip `status`, which could misreport a live daemon as stopped, and run `stop` from `/`.
- Startup follow-up reload: request it through `manifestWatcher.check`, which waits out the same debounce as a save. Never read the manifest beside the watcher (that would apply a save made during startup once, apply it again on the file event, and stop/restore services twice on launch failure).

## Partial stacks, service groups, and `stopped` services

- `devhost start <service...>` accepts service names and group names from `[groups]`. Selection runs the named services, group members, `alwaysStart` services, and their `dependsOn` chains (`started_service_names` in `src/services/resolve.rs`).
- Groups merge from includes; validate service references after the complete merge, reject duplicate group names and service-name collisions, and retain requested group names for membership changes on reload.
- `ResolvedManifest.services` holds only started services, so claims, routes, watches, worktree groups, and health cover nothing else. `ResolvedManifest.stopped` holds the remaining services with resolved addresses.
- Read `stopped` wherever a started service can reference another service (templates, `create_injected_service_environment`), and preserve a stopped service's automatic port across reloads: an address that changes when a service starts restarts every service referencing it.
- Starting a stopped service goes through reload application with an extended list of requested names so it inherits claim, launch, routing, and rollback behavior.
- Dependency order lists every service; skip names absent from `services`. Reloads and stack restarts forward the current requested names.
- A service joining a repository group must not restart its siblings: reload group expansion propagates changes through a repository only from services the previous manifest already ran.

## Worktrees discovery, switching, and recovery

- Worktrees are enabled by default; `[worktrees].enabled = false` disables discovery and saved-selection restore.
- Discovery runs via the picker Refresh button and on picker open, finding additions and inactive deletions without manifest edits.
- A missing running selection stops that repository's services and watchers, retains its selected path with a recovery error, and blocks new tool launches until explicit checkout recovery; other repositories stay independent.
- "Missing" means deleted, no longer registered with Git, or part of another repository—nothing else. The running checkout's manifest belongs to hot reload, so refresh judges the checkout without reading it and never stops services over an invalid edit, missing service directory, or another stack's claim (`worktree_list_leaves_a_rejected_running_manifest_to_hot_reload`).
- A refresh is a read, so it never starts blocked services either. After a saved checkout's invalid manifest is fixed, refresh marks the checkout available but keeps the stored error and an empty `runningPath`; an explicit switch to that checkout (**Retry** in the picker) starts its services (`saved_checkout_blocked_by_an_invalid_manifest_starts_on_retry_and_not_on_refresh`).
- Restarting one of those blocked services performs the same switch as **Retry**, because the accepted manifest still describes the configured checkout. While the selected checkout stays invalid, the restart fails and starts nothing, so `runningPath` always names the checkout whose services run (`restarting_a_blocked_service_runs_the_saved_checkout_or_nothing`). After a failed switch rollback the accepted manifest already belongs to the selected checkout, and a restart recovers only that repository's services.
- An external service blocks its repository from switching to any linked worktree, including a saved one at startup. Switching to the configured checkout stays allowed, so the picker and the recovery page can always bring the services back (`saved_checkout_blocked_by_an_external_service_can_return_to_the_configured_checkout`).
- When enabled, keep all services sharing a Git common directory in one selected checkout, persisting one active stack selection per original manifest path before restarting.
- Switch sequence: load the target checkout's manifest at the repository-relative path, resolve includes/services/directories/routes, validate before stopping the entire managed stack in reverse dependency order, start in dependency order, and use each daemon's launch cwd for its stop command. Services outside Git participate in full-stack switching.
- Keep the ownership path (original root manifest path) stable; the stack adopts the target manifest's settings, including `name`. Watch the selected manifest after success; restore the previous stack and selection on failure.
- Reload transitions:
  - Turning worktrees on during reload forgets the saved selection (`forgetWorktreeSelection`) so the running checkout stays.
  - A disk reload turning worktrees off while `selectionAwayFromRoot` reports another checkout switches back to the configured checkout through `switchWorktreeLocked` instead of applying the edit in place.
- Missing saved selections stay stopped for explicit recovery; never silently fall back or leave a partially switched group running.
- Ordinary startup is not a switch: a single failing service is recovered alone and never stops healthy sibling services in its repository.

## Process containment and socket inheritance

- Treat service cleanup as a generic containment contract with platform-specific backends; never hardcode Linux-only assumptions into shared orchestration code.
- Linux uses stronger containment primitives (`PR_SET_CHILD_SUBREAPER` and `pidfd` where supported); macOS and other platforms are best-effort. Keep user-facing docs honest about those differences.
- Descendant tracking and the post-signal managed-port watch (`lateListenerMonitorDuration`, 2 seconds after each stop) run on every platform; listeners come from `/proc` on Linux and `lsof` elsewhere (a missing `lsof` detects none).
- Read the process table in-process: `/proc` on Linux, `kern.proc.all` sysctl on macOS.
- Never trust a bare PID: `src/services/containment.rs` records each descendant with its `src/procid.rs` start identity, walks the tree from the root only while the root keeps its identity, drops entries whose PID is gone/zombie/reused, keeps an adopted daemon whose identity is unchanged, and verifies start identity (`pidfd` on Linux where supported) immediately before signalling. Platforms without a start identity fall back to PID alone.
- Services that intentionally daemonize, detach, or escape the tracked foreground tree are unsupported in foreground `command` mode unless using a cooperative lifecycle contract; use daemon lifecycle mode instead.
- Start every long-lived child (services, daemon lifecycle commands, Caddy, the shared daemon, chat agents, remote leases) through `crate::sockets::inherit_standard_streams_only`. On macOS, close-on-exec is set on new sockets/accepted connections in a separate call, so a child spawned concurrently would inherit a closed listener or connection and hold its port for life.
- Auto-port checks and file server starts wait up to two seconds for connections a stopped server closed, and fail immediately while something still listens.
