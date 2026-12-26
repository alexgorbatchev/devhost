---
created_on: 2026-06-26 21:23
last_modified: 2026-12-16 05:38
status: current
---

# Repo Discovery and Manifest Setup

When initializing, drafting, or setting up a `devhost.toml` manifest for a repository, follow these procedures to discover service parameters and establish correct configurations.

---

## 1. Repo Discovery

Before proposing any manifest shape, inspect the repository to answer these questions with evidence instead of guessing:

- Where is the most likely location to run `devhost` from?
- Should the manifest live at the repo root or a workspace/package boundary?
- Which services are real HTTP entrypoints versus background dependencies?
- What command should start each service?
- Which services expose HTTP and need a routed `host`?
- Which ports are fixed already, and which services can use `port = "auto"`?
- Does any service already expose a health endpoint worth using?

### What to inspect:

- Root and workspace `package.json` configurations.
- Workspace `README.md` and `AGENTS.md` guidelines.
- Docker or Compose files (when present).
- Environment examples (`.env.example`) and app config files that declare ports or bind hosts.

Resolve commands, ports, health checks, and manifest placement from this evidence. Ask only for consequential missing information and continue independent discovery while it is pending.

---

## 2. Portable service names

Read the machine configuration before choosing routing. Reuse the repository's established app labels, or derive distinct labels from the discovered project and service names. Write short DNS labels such as `host = "shop"` and `host = "shop-api"`; services sharing one browser origin use the same label with different paths. Give `host` to routed services alone; background services stay without one.

The machine's top-level `domainSuffix` defaults to `.localhost` for local routing. A configured `[remote]` selects remote routing automatically and appends its own `domainSuffix`; read [remote previews](remote-previews.md) before configuring or using it. `--local` selects local routing on an enrolled machine. Resolve machine-specific suffixes in the environment's configuration source so the manifest stays portable.

Use an explicitly requested full hostname for local-only routing. Ask about the domain only when a requested DNS choice is unresolved; existing machine settings and accepted user choices supply that decision for ordinary setup. Remote routing requires short labels and reports dotted values as configuration errors.

---

## 3. Writing and Outputting Manifest

When writing the finalized manifest:

- Place `devhost.toml` at the discovered manifest location.
- Keep comments minimal unless the user explicitly asks for an annotated file.
- Ensure shared Caddy is running with `devhost caddy start`, start through the repository's established wrapper when available, and verify the routed page at the URL printed by devhost before sharing it.
- Explain any assumptions that still remain.
- Name any unresolved gaps before claiming the manifest is ready.

For fixed or automatic ports, customize the implicit TCP readiness budget with `[services.<name>.health]` and `timeout = 60000` (milliseconds). Set `http = "/health"` to probe the service's direct HTTP endpoint instead. Use the discovered endpoint path. The full equivalent is `http = "{{ services.<name>.url }}/health"`; `url` builds the HTTP base from the assigned port and connectable loopback address, including IPv6 brackets. Use it in command arguments and environment values for direct HTTP connections too. The `host` property supplies the first public routing hostname, falling back to the bind host, so it can name Caddy rather than the application's listener. Health HTTP targets resolve to loopback HTTP/HTTPS URLs before launch; port retries and reloads rebuild their templates and retain timing settings.

## 4. Git Worktree Selection

Worktree support is enabled by default. When configuring repository services or selecting a checkout:

1. Run `git -C <service-cwd> worktree list --porcelain` for each service repository. Require Git on `PATH` and keep configured directories in one checkout per repository. For a submodule whose main entry names its Git metadata directory, use `git -C <metadata-directory> rev-parse --show-toplevel` to read the actual checkout; devhost resolves that entry automatically.
2. Omit `[worktrees]` to keep checkout selection enabled. An empty table or `enabled = true` also enables it. Set `[worktrees].enabled = false` only to disable discovery and saved-selection restore; services then use their configured directories. `enabled` is the only key of that table: a selection covers a whole repository and is saved automatically.
3. Open the separate **Worktrees** toolbar button to see checkout choices directly. For multiple repositories, use the header selector. Use **Switch and restart stack**. Read the current branch beside the fork icon, including on the default branch; detached checkouts show their abbreviated commit ID. Use **Find worktree** at the bottom to filter; click an unavailable badge for its reason.
4. Load the selected checkout's manifest and includes. Configured checkouts without a local manifest use their owning stack's manifest, including one outside their repository. An existing checkout-local manifest takes precedence. For new target checkouts, locate it at the same repository-relative path, or at the checkout root under the original filename when the original manifest is outside the repository. Expect the entire managed stack to restart using that configuration's services, commands, environments, directories, and routes. Preserve the ownership path, the original root manifest path; the stack takes the target manifest's name and its other settings.
5. Explain that one active stack selection is saved per original manifest path and restored before services start on the next run. When the saved checkout's manifest is invalid at startup, its repository's services stay stopped: fix that manifest, then press **Retry** in the picker or restart one of the stopped services. Either one restarts the whole stack in the saved checkout, and fails with the reason while the manifest is still invalid. Invalid targets leave the current stack running; launch or routing failures attempt restoration of the prior stack and selection. Read restoration errors and recover stopped services explicitly. Expect later edits to reload from the selected manifest and includes.
6. Refresh the checkout picker to discover newly created or deleted worktrees. A missing running checkout stops its repository services and blocks new tools there until an available checkout is selected. An invalid edit to the running checkout's manifest leaves its services running through every refresh; read its `configuration reload rejected` reason, fix the file, and save again. Use the standalone recovery page when the toolbar is disabled. A successful switch reloads the current browser URL; when the target lacks that app route, use the proxy's 404 list of available routes.
7. Report blocked switches to linked worktrees for repositories containing externally owned services. When a saved worktree leaves such a repository stopped at startup, use **Return to configured checkout** in the picker or **Switch worktree** on a recovery page; devhost starts the services from the configured checkout and saves that choice. Existing chat sessions keep their original directories; start a new conversation to have the agent work in the selected checkout.

## 5. Managed Caddy Startup

Start the shared proxy with `devhost caddy start` before launching stacks, and stop it manually with `devhost caddy stop` after its stacks stop.

Set the proxy's listeners in the devhost config file, which every stack on the machine shares: `config.toml` in `$DEVHOST_CONFIG_DIR`, else in `$XDG_CONFIG_HOME/devhost`, else in `~/.config/devhost`. Its `[caddy]` table takes `adminAddress` (default `"127.0.0.1:20197"`), `bindHost` (`"127.0.0.1"`, `"0.0.0.0"`, `"::1"`, or `"::"`; default `"0.0.0.0"`), `http` (default `false`), `httpPort` (default `80`), `httpsPort` (default `443`), `stackDirectoryHost` (hostname string, default `"devhost.localhost"`), `stackDirectoryAllowRemote` (bool, default `false`), and `cdnCache` (bool, default `false`). The stack directory follows this hostname and HTTPS port, and serves HTTP on `httpPort` when `http = true`; saving a new hostname moves it. Enable `stackDirectoryAllowRemote` for other devices to read URLs and raw configuration files without authentication; read-only and same-origin checks remain enforced, and the per-stack snapshot stays local-only. A hostname owned by a running project is rejected. With `cdnCache = false` the proxy sends `CDN-Cache-Control: no-store` with every response, replacing a value the application sent. The header tells a CDN in front of devhost to store nothing; a caching rule at the CDN, or a header the application addresses to that CDN such as `Cloudflare-CDN-Cache-Control`, takes precedence there. Browsers cache as each response's `Cache-Control` says. Set `cdnCache = true` when the gateway authenticates before its cache and edge caching is wanted: devhost then adds no `CDN-Cache-Control`, and an application's own value passes through. A missing file uses the defaults; unknown keys, out-of-range ports, non-boolean flags, and an empty admin address are rejected. A manifest `[caddy]` table is rejected with an error naming the config file.

`devhost caddy start` starts the proxy with the config file's settings, and each stack applies them when it starts. Every running stack watches the file: saving `[caddy]` settings moves the proxy with one reload sent to the admin address it runs, so `adminAddress` changes like any port, and each stack prints its service URLs again. Services, routes, and sessions keep running. An invalid file, or settings Caddy rejects, prints `shared Caddy settings rejected` with the reason and leaves the proxy on the settings it runs; check for that line before reporting a change applied.

After upgrades that require a fresh Caddy process, `devhost caddy start` or the next stack startup automatically restarts the shared proxy once. Every stack briefly loses proxy connections; registered routes, certificate storage and CA trust are preserved. Ordinary route and listener changes use reloads. Installing a binary leaves existing processes running; upgrade and restart older stack processes as well, since releases predating restart tracking can still generate their previous configuration. A tracked runtime policy newer than the current devhost supports causes shared configuration changes to fail with an upgrade instruction. An unverifiable proxy owner causes automatic restart to fail while leaving the process running.

The proxy keeps its settings when the last route is removed. `devhost caddy stop` and `devhost caddy trust` reach it through the admin address it runs.

## 6. Configuration Hot Reload

For manual recovery, restart an individual service to reuse its assigned port. If an automatic port is occupied, choose **Restart Stack** in Services or the recovery overlay. This relaunches all managed services using the last accepted manifest, refreshes automatic ports and their injected references, and retains fixed ports, selected checkouts, control listeners, and chat sessions. External processes keep running. Check the response and retained logs for launch, routing, or restoration failures before claiming recovery, then retry the action after addressing the failure. A fixed-port conflict requires freeing the port or changing its manifest setting.

Save service changes to the active checkout's manifest or an included manifest while devhost is running. Files added or deleted under an `includes` glob also change the stack. Wait for `configuration reloaded`; invalid or conflicting edits print `configuration reload rejected` and leave the running stack unchanged. Removing the root manifest the stack was started from, or its project directory, shuts the stack down gracefully once the file has been missing for about two seconds; the stack log names the missing manifest. Restore the file and run `devhost start` to bring the stack back.

Every manifest setting reloads: `name`, `killZombies`, devtools settings, including chat and page selection, and `[worktrees].enabled` apply without restarting devhost or its services. Set `[devtools.chat].prompt` to replace the default worktree, validation, local-main merge, and cleanup instructions, or to an empty string to omit them. The next send in an existing conversation receives the reloaded prompt. Running chat sessions keep running when chat is turned off, and reappear when it is turned back on. Turning worktrees on keeps the running checkout and forgets a selection an earlier run saved; turning them off while another checkout runs switches back to the root checkout, whose manifest then applies. Changing `devtools.idleTimeout` takes effect unless `--idle-timeout` is set.

Expect affected services, their dependents, and affected repository groups to restart in dependency order after stopping in reverse order. Compatible automatic ports and saved checkout selections are retained. Changing ports exported through `DEVHOST_PORT_*` can restart otherwise unchanged services. Existing chat sessions and control connections remain available.

Read launch, routing, and restoration errors when a reload fails. Devhost attempts to restore the previous services and routes. Recover stopped services explicitly if restoration also fails; repair the manifest and save again to retry the desired configuration. Use the selected checkout's manifest and includes after switching.
