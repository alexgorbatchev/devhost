---
created_on: 2026-12-26 05:23
last_modified: 2026-12-29 17:40
status: current
---

# Shared supervisor daemon and detached startup lifecycle

Maintained internal reference for `apps/devhost/src/daemon/` and `apps/devhost/src/services/detach.rs`. Covers the single on-demand supervisor daemon, IPC security, `stack_id` decoupling, `devhost start --detach`, and `stack restart` / `restart` upgrades.

## Shared supervisor daemon (`devhost _daemon`)

Owned by `src/daemon/{mod.rs,protocol.rs,server.rs,client.rs}`:

- All manifest stacks and standalone `devhost serve` sessions in one state directory share a single on-demand supervisor daemon (`devhost _daemon --state-dir <dir>`).
- Startup and discovery are serialized by `<state>/daemon.lock`, advertised via atomic `0600` `<state>/daemon.json`, and served over a `0600` Unix socket inside a `0700` owner-verified directory (`<state>/run/daemon-<pid>.sock`, falling back to `<tmp>/dh-<euid>-<hash12>/d-<pid>.sock` when the path exceeds 90 bytes).
- Daemon startup calls `chdir("/")` with deterministic `umask(0o022)`.
- Before binding its socket, the daemon calls `session::outlive_session` for itself and for a managed Caddy that already runs (`src/session.rs`). `setsid` does not leave a systemd control group, so a daemon started in a unit of `user@<uid>.service` (a terminal, editor, or agent scope) would be killed with that unit, taking every project's stacks along. The call moves the process to a transient `devhost-<role>-<pid>-<time>.scope` through `busctl`, with `OOMPolicy=continue`. Processes in a login session (`session-<n>.scope`) stay there: they survive a logout by default, while the user's service manager may not. A failed move is logged and never blocks startup.
- macOS has no control group to leave, and moving an existing PID cannot help there: a program that runs devhost (the T3 Code Claude adapter, for example) polls the process table while its CLI runs, records every descendant by PID and start time, and SIGKILLs the survivors (their whole group when `pgid == pid`) when the CLI exits, about 120 s after a turn ends. `setsid`, a new process group and a parent PID of 1 do not hide a recorded process, and the client used to wait seconds for readiness with the supervisor as its child. So `spawn_daemon` on macOS never forks the supervisor: `launch_daemon_job` (`src/daemon/client.rs`) has launchd create it through `src/launchd.rs`:
  - The job is transient: label `local.devhost.supervisor.<16 hex>`, property list `<state>/launchd/<label>.plist`, bootstrapped into `gui/<uid>` and, if that domain refuses it, `user/<uid>` (a GUI session refuses `user/<uid>`; SSH sessions may lack `gui/<uid>`). Both refusals go into the `the stack supervisor could not be launched: launchd refused job ...` cause.
  - `RunAtLoad`, `KeepAlive = false` (no restart loop), `AbandonProcessGroup = true` (stack services survive the job), `ProcessType = Interactive` (no background throttling), `WorkingDirectory = /`, stdin `/dev/null`, stdout and stderr appended to `daemon.log` (pre-created `0600`; launchd appends and keeps the mode).
  - `EnvironmentVariables` carry the client's whole environment with the command's removals (the private devhost variables) minus launchd-owned `XPC_SERVICE_NAME`, `XPC_FLAGS` and `LaunchInstanceID`. Values that are not UTF-8 or hold XML-illegal control characters are dropped from the daemon's own environment only; stacks still get the exact client environment through `StoredLaunchSpec.environment` and `non_unicode_environment`. `SoftResourceLimits`/`HardResourceLimits` `NumberOfFiles` copy the client's finite `RLIMIT_NOFILE`, because launchd's default soft limit is 256.
  - launchd runs `ProgramArguments[0]` by path only, so a bare program name resolves against the job's `PATH` before rendering, and an unresolvable one fails the start.
  - Readiness is unchanged: the client polls `launchctl print` for the job's PID, then `Hello` on `daemon-<pid>.sock`. A job that ends first fails with `daemon exited early (exit code <n>)`; a timeout boots the job out.
  - The daemon gets its label through hidden `_daemon --launchd-label`. `run_daemon` calls `launchd::release_own_job` after `serve` returns on every path (idle shutdown, `devhost stop`, drain by `devhost restart`, signal, startup error): it deletes the property list, ignores `SIGTERM` and spawns `launchctl bootout` without waiting, because bootout stops the job's process and waits for it. A supervisor that crashes leaves a loaded job that is not running; `launchd::remove_stale` boots out such jobs of `<state>/launchd/` under the daemon lock before every launch, and keeps running ones.
- Peer and context verification:
  - On `accept`, verify peer UID (`SO_PEERCRED` / `getpeereid`).
  - On `Hello`, verify `PROTOCOL_VERSION` and the execution-context fingerprint (UID plus Linux namespaces, seccomp, and `NoNewPrivs`).
- Environment forwarding: strip private devhost env vars while forwarding per-stack UTF-8 and non-UTF-8 environments.
- Thread and process isolation:
  - Isolate stack threads with RAII `StackCleanup` unwind guards and `catch_unwind`.
  - Join retired stack and connection threads in the accept loop.
  - Reap both tracked and untracked Linux `PR_SET_CHILD_SUBREAPER` orphan zombies without touching registered `DirectChildGuard` PIDs.
  - Exit automatically once the last stack stops.
- `stack_id` decoupling: each stack or `serve` session gets a unique `stack_id` decoupled from the shared daemon PID across stack records (`stacks/<stack_id>.json`), host/port claims, routes, devtools origin verification, worktree owner lookups, in-process `killZombies` cancellation, and `StackDirectoryPage` React keys.
- `devhost stop` never signals a live daemon PID directly.

## Detached start (`devhost start --detach`)

Owned by `src/daemon/client.rs` (`run_detached`) and `src/services/detach.rs`:

- Supported on Linux and macOS only (`check_detach_platform`).
- Every path to one manifest shares one launch lock, one append-only `0600` log, and one failure record under `<state>/logs/`, named `stack-<SHA-256 of manifest_identity>`.
- Idempotency under the launch lock:
  - A live stack with the same manifest identity (detached or foreground) is reported as `Already running` and exits `0`. Keep this check under the lock; without it, a losing caller can report a stack that immediately fails, leaving none running.
  - A caller releases the lock when it returns (which can happen before its stack settles if it stops waiting for a failed stack's cleanup or dies). Therefore a stack recording this manifest's detached log that is not yet `Ready` is not reported immediately: `await_earlier_start` waits, within the same timeout budget and signal handling as the lock, until the stack is `Ready` (report `Already running`) or gone (launch).
  - Restart replacements record a log under `<state>/restart-*` and foreground stacks record none, so neither is waited for by `await_earlier_start`.
- Readiness handshake:
  - The stack record and daemon `Ready` event form the handshake.
  - Strict detached startup publishes `Ready` only after routes and both watchers are live and a final recheck of every started service (including external services) passes both exit status and a health re-probe.
  - Before readiness, any launch, health, or routing failure stops the attempt (unlike foreground startup, which retains browser recovery).
  - When a service causes a strict startup failure, write that service to `<log stem>.failure.json` before cleanup, because neither its exit code nor its removed stack record can name it afterward.
- Timeout and failure reporting:
  - The lock wait and readiness share the `detached_startup_timeout` budget.
  - End every failure with a `Failure` naming the cause and log path, following up to 30 lines of the attempt's log tail once launched.

## `stack restart` and `restart` upgrades

- `stack restart` resolves one project manifest even with `--all` (restarting in-place via the `RestartStack` RPC unless upgrading a single-stack daemon).
- `restart` exports specs, drains old daemons while preserving un-reopenable file serve sessions, retires removed launch directories, converts legacy pre-daemon stack processes into `StoredLaunchSpec`s, and starts replacements inside a fresh daemon.
- Public output contract: the success, already-running, `Log:`, log-tail, and failure lines are public output. Keep `packages/docs/src/content/docs/reference/output.md` ("Detached start"), `reference/cli.md`, `guides/stack-lifecycle.md`, `start --help`, `skills/devhost/SKILL.md`, `tests/detach_lifecycle.rs`, and `tests/single_daemon.rs` synchronized whenever any output line or behavior changes.
