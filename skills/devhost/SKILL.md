---
name: devhost
description: Use when running devhost, serving static files or Markdown, launching commands with discovered HTTP ports, routing an existing HTTP port, sharing remote previews through an outbound relay, reading or changing devhost.toml, bootstrapping a manifest, or operating a stack or the shared Caddy proxy.
author: alexgorbatchev
metadata:
  created_on: 2026-06-26 14:23
  last_modified: 2026-12-29 17:40
  status: current
---

devhost runs the services a `devhost.toml` manifest declares behind HTTPS hostnames on one shared Caddy proxy, with health checks, hot reload, browser recovery pages and a devtools toolbar. It also serves a directory, an existing port, or an ad-hoc command without a manifest.

## First run

```bash
devhost caddy download          # once, on a machine with no caddy on PATH
devhost caddy privileged-ports  # once, on Linux (runs sudo setcap)
devhost caddy start             # installs Caddy's root certificate once per machine
devhost start                   # or: AGENT=1 devhost start --detach
```

`devhost caddy start` asks for the user's password at a terminal to trust the certificate. Under `AGENT=1` or without a terminal it warns `managed caddy local CA is not trusted, ...` instead; ask the user to run `devhost caddy trust` in their own terminal.

When the stack has to outlive the shell or agent session, use `AGENT=1 devhost start --detach`. Before drafting or changing a manifest, follow [setup](references/setup.md). For a preview viewed from a phone or another network, read [remote previews](references/remote-previews.md) first and return the HTTPS URL that startup prints, verified through the public gateway.

## Output and exit codes

Each line starts with a tag, `[<service>]`, `[<stack name>]` or `[devhost]`, plus `:<PID>` for one process (`[web:48211]`), then `ERROR`, `WARN` or `INFO`. Service stdout is `INFO` and stderr `ERROR`. `INFO` and `WARN` go to stdout; `ERROR`, hints and manifest warnings go to stderr. `AGENT=1` (`true`, `yes`) prints single-spaced lines without colors or wrapping, such as `[devhost] ERROR <complete error>`, and `key: value` help. devhost folds home paths to `~` in its own messages; child output and machine-readable lists keep raw paths.

Exit 0 on success and 1 on failure. A foreground `devhost start` ended by a signal exits `128 + signal` (130 after Ctrl-C, 143 after SIGTERM). A service killed by a signal from elsewhere is reported with `128 + signal` as its exit code (137 for SIGKILL); a preceding devhost log line explains a `SIGTERM (signal 15)` devhost sent itself after a failed health check.

## Commands

- `devhost start [service...]`: start the manifest's services in the foreground. Arguments are service or `[groups]` names; devhost also starts their `dependsOn` chains and every `alwaysStart = true` service, and leaves the rest stopped. Unknown names fail with `unknown service or group` (or `unknown service`). After startup stdout has one `[<service>] INFO <url>` line per routed URL and `not started: a, b` for stopped services. Within one state directory a manifest, root or included, belongs to one live stack; a second start fails naming the owner and the stop command to run.
- `devhost start --detach [service...]` (Linux and macOS): starts the stack in the shared supervisor, which runs apart from the calling process (on macOS launchd starts it, so a terminal or agent that kills its own leftover processes leaves it running), and waits until every started service is healthy and routed, then prints `[<name>:<pid>] INFO devhost [<version>] · Started.`, one URL per line, and `Log: <path>` (one private log per manifest under `<state>/logs/`), and exits 0. If the same manifest already runs in the requested local or remote mode, it prints `... · Already running.` with that stack's `Log:` line and exits 0; rerun it to recover the URLs. On failure it stops the attempt, prints `Startup log tail:` with up to 30 lines on stderr, and exits 1 with `[devhost] ERROR <cause>; full log: <path>`. Causes: `service <name> did not become ready`, `the stack exited before it was ready (exit code <n>)`, `the stack was not ready within <duration>`, `received SIGINT (Ctrl-C) (signal 2) before the stack was ready`, `the stack supervisor could not be launched: <error>`. A cause ending `; the stack (PID <pid>) is still stopping` means cleanup continues in the background.
- `devhost stop`: stop this manifest's stack, waiting up to 15 seconds; exits 0 when none runs. `--worktrees`, `-w` stops every stack of the same Git repository, including linked worktrees.
- `devhost service list`: service names, one per line, alphabetical. `--startable` omits `alwaysStart` services: `devhost start $(devhost service list --startable | fzf --multi)`.
- `devhost stack info`: the stack for the current project. Exit 0 means every started service is ready; 1 means one is starting, restarting, exited, failed or unhealthy, or no stack matched. `AGENT=1` prints a `stack ...` line (name, `version`, PID, mode, ready, `manifest`, `manifestFiles`, `controlPort`, `log`, `createdAt`) and one `service ...` line per service (`name`, `state`, `primary=true`, `exitCode`, `since`, `port`, `url`, and `last`, the last output line of an exited or failed service). Use it to confirm readiness after edits and restarts.
- `devhost stack list`: one line per manifest-backed stack, the supervisor PID, a tab, and the absolute manifest path (which may contain spaces). Signaling that PID stops every stack it hosts, so stop stacks with `devhost stop --manifest "$(devhost stack list | fzf | cut -f2)"`. `--sessions` lists serve sessions as PID, tab, session name.
- `devhost stack find <query>`: stacks matching a URL (exact hostname), a hostname, stack name or manifest path substring, in the `stack list` format; no match prints nothing and exits 0.
- `devhost restart`: after installing a new binary, replace every stack and serve session in the state directory with ones running the new executable; run it from a separate terminal. `devhost stack restart` (`--all`, `-a` names the current project explicitly) restarts one project stack. Replacements keep their service selection, flags and worktree choice, run in the background with logs under `<state>/restart-<random>/`, and are stopped with `devhost stop` or `devhost stop --session <name>`. Any failed replacement exits 1.
- `devhost serve`: serves the current directory, `--dir <directory>`, or routes `--port <port>` on `127.0.0.1`, at the required `--domain`: a full hostname (`notes.localhost`) is exact and local; a short label (`notes`) uses the configured `[remote]` relay and suffix, else the machine's local `domainSuffix`. A relay failure exits 1. Markdown renders with GitHub styling; directories serve `index.html`, `index.md`, `README.md`, then a listing. Dotfiles and paths outside the root are hidden.
- `devhost serve [command...]`: runs a quoted shell command through `/bin/sh -c`, or argv after `--`, and routes every HTTP listener in its process tree as `<name>-<id><suffix>` (`<name>-<id>-<port><suffix>` for several). `--name`, `-n` overrides the inferred app name; `--startup-timeout` bounds the wait for the first listener. With `--detach` it prints the session ID, URLs, log path and stop command. Address sessions with `devhost stack info --session <name>` and `devhost stop --session <name>`.
- `devhost caddy start` / `devhost caddy stop`: the shared proxy, which outlives stacks and, like the supervisor, the command that started it (on macOS through a launchd job that ends once Caddy runs). `devhost caddy trust`, `devhost caddy print-root-cert`, `devhost caddy download`, `devhost caddy privileged-ports`, and on macOS `devhost caddy trust-remote [ssh-target]` (trusts another machine's Caddy certificate over SSH). A Linux permission failure on port 443 needs `devhost caddy privileged-ports`.
- `devhost skill` prints the skill install command; `devhost skill install <dir>` Git-installs the skill into `<dir>/devhost`, refusing an existing one, and prints `installed: <path>`. `devhost help` and `devhost completion` are standard; `devhost`, `devhost caddy`, `devhost service`, `devhost stack` and `devhost completion` print help when run alone.

### Flags

- `--manifest`, `-m` (path): the `devhost.toml` for `start`, `stop`, `stack info`, `stack restart`, `service list`. Default: `DEVHOST_MANIFEST`, else the nearest `devhost.toml` up to the Git root. Stacks are identified by the resolved file, so any path to it works.
- `--detach` (bool, default false): `start` and command-mode `serve`, long form only.
- `--remote`, `-r` / `--local`, `-l` (bool, default false): `start`, and file and port `serve` with a short `--domain` label. A configured `[remote]` already selects remote mode; `--remote` requires it and `--local` routes locally. They are mutually exclusive.
- `--debug`, `-d` (bool, default false): `start` only, shows Caddy's output. On `serve`, `-d` is `--domain`.
- `--idle-timeout`, `-i` (string duration such as `30s`): `start` only; stop after that long without traffic. Zero or negative disables it. Overrides `DEVHOST_IDLE_TIMEOUT`, which overrides `[devtools].idleTimeout`.
- `--domain`, `-d` (string), `--dir` (path, default current directory), `--port`, `-p` (int32, 1-65535): file and port `serve`; `--dir` and `--port` are mutually exclusive.
- `--name`, `-n` (string), `--startup-timeout`, `-s` (string, default `30s`): command-mode `serve`.
- `--session`, `-s` (string): `stop` and `stack info`, selecting a serve session. `--sessions`, `-s` (bool): `stack list`.
- `--worktrees`, `-w`; `--startable`, `-s`; `--all`, `-a` (bool): as above. `--help`, `-h`; `--version`, `-v` (root only).

### Environment

`DEVHOST_MANIFEST` (manifest path), `DEVHOST_STATE_DIR` (else `$XDG_STATE_HOME/devhost`, else `~/.local/state/devhost`; a relative path resolves against the current directory), `DEVHOST_CONFIG_DIR` (shared `config.toml`; else `$XDG_CONFIG_HOME/devhost`, else `~/.config/devhost`; a relative path resolves against the current directory), `DEVHOST_IDLE_TIMEOUT`, `DEVHOST_DEV_SOURCE_DIR` (a devhost checkout for live devtools assets), `AGENT`, and `NO_COLOR`/`TERM=dumb`/`COLUMNS` for human output.

## Manifest rules

devhost rejects a manifest that breaks these rules. [manifest example](references/manifest-example.md) shows every key.

- Keys are camelCase (`dependsOn`, `bindHost`, `injectPort`, `killZombies`). Service names match `^[a-z][a-z0-9-]*$`. `includes` merges sub-manifests by path or glob.
- `[groups]` maps a group name to a non-empty array of service names, such as `app = ["app-frontend"]`; group names are unique across includes and distinct from service names, and nested groups are rejected.
- `command` is best a string array. devhost sets `PORT` and `DEVHOST_PORT_<NAME>` but expands nothing in `command`; use `["sh", "-c", "exec tool --port \"$PORT\""]` to pass the port as an argument.
- Every command, daemon or external service sets `port` (a number or `"auto"`) or `health`. Omitted `health` means TCP readiness on the port. Use at most one probe: `tcp`, `http` (`"/health"` is shorthand for the service's own URL), or `process = true` for unrouted managed foreground services. `timeout` is the total budget in ms (default `30000`), `interval` the delay (default `200`).
- `host` is a short DNS label or an array of them (`"web"`, `["web", "admin"]`); the first is primary. devhost appends the machine's `domainSuffix` (default `.localhost`) or, in remote mode, `remote.domainSuffix`. Dotted hostnames work only for local routing. Routed services use `tcp` or `http` health.
- `bindHost` is `127.0.0.1` (default), `0.0.0.0`, `::1` or `::` and must match where the app actually listens; a Vite server on `::1` needs `bindHost = "::1"` (see [Vite and Storybook](references/vite-storybook-integration.md), which also covers `allowedHosts`).
- Connect services with `{{ services.<name>.url }}` (direct HTTP base, no trailing slash), `.port`, `.bindHost` or `.host` (first public hostname), and environment with `{{ env.NAME }}`; an undefined variable fails loading. References resolve for stopped services too; `dependsOn` starts them.
- `primary = true` on at most one service. `managed = false` marks an external process: it needs a fixed `port` or explicit `tcp`/`http` health and has no `command`, `injectPort` or `"auto"` port. A daemon uses `[services.<name>.lifecycle]` with `mode = "daemon"`, `start` and `stop` (optional `status`), no `command`, and a fixed port or `tcp`/`http` health.
- `serve = "<dir>"` runs the built-in file server as a service, with an automatic port and no `command`, `cwd`, `env`, `watch`, `lifecycle` or process health.
- Relative `cwd` resolves against the declaring manifest and stays inside it; absolute `cwd` is used as written. Relative `watch` paths resolve from the service `cwd`.
- `proxyLocalOrigin = true` only for servers that require a local Host/Origin, such as Bun HTML/HMR; it answers cross-origin requests with 403.
- `killZombies` (default `true`) kills processes from the same manifest path that still hold its hosts or ports.
- Shared proxy settings live in the `[caddy]` table of `config.toml`; a manifest `[caddy]` table is rejected; see [setup](references/setup.md#5-managed-caddy-startup).

Saving the manifest or an include hot-reloads every setting. `configuration reloaded: <files>` confirms an edit applied; `configuration reload rejected` leaves the running stack unchanged, so read it before claiming a change. Removing the root manifest or its project directory stops the stack after about two seconds and logs `Root manifest <path> was removed; shutting down the stack.` Affected services and their dependents restart; see [setup](references/setup.md#6-configuration-hot-reload).

## Recovery and browser tools

A failing service leaves the stack running; its routed URL shows status, logs and **Restart**. **Restart Stack** relaunches managed services with fresh automatic ports; fixed-port conflicts need the port freed. `https://devhost.localhost/` lists running stacks. Toolbar features (chat with a coding agent, page annotations, worktree picker, config editor, resource readouts, third-party devtools launchers) are configured under `[devtools.*]` and `[worktrees]`; see the [devtools guide](https://alexgorbatchev.github.io/devhost/guides/devtools/) and [setup](references/setup.md#4-git-worktree-selection). The full documentation is at <https://alexgorbatchev.github.io/devhost/>.

A routed stack that reaches its idle timeout stops its managed services and releases their ports. Its preview URL shows the last activity, shutdown time and configured timeout while the supervisor is running. **Restart stack** repeats the original launch in the background and reopens the same URL. A foreground launch exits 0 at timeout, and `devhost stack info` reports the idle stack with exit 1. A new `devhost start` replaces the idle launch, and `devhost stop` removes the timeout page and frees the hostname.

## Contributing fixes

When you verify a bug in this tool or a mismatch between this skill and the tool, fix it in
<https://github.com/alexgorbatchev/devhost> with a regression test that fails without the fix, and open a
pull request. Use a minimal sanitized reproduction; keep raw logs, transcripts, credentials, private
endpoints and caller data out of the pull request.
