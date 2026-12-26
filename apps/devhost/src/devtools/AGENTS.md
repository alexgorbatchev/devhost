# Devtools control server and native chat (`apps/devhost/src/devtools/`)

Local contributor rules for the Rust devtools control server, asset serving, source-checkout rebuilds, config editor writes, WebSocket streams, resource usage, native Codex/Claude chat, and live agent activity. Inherit build, test, and documentation rules from `../../AGENTS.md`.

Load these references before modifying the matching behavior:

- Control server guards, WebSockets, resources, native chat & agent activity: [Native chat and control server contracts](../../../../docs/internal/references/native-chat-and-control-server.md)
- Source-checkout live UI rebuild loop (`src/devtools/dev_source.rs`): [On-demand asset development loop](../../../../docs/internal/references/on-demand-assets-dev-loop.md)

## Core invariants

- **Request security (`request_guard.rs`):** Control requests are token-free for trusted local dev. Unsafe methods and WebSocket upgrades require valid same-origin (`Sec-Fetch-Site` / `Origin`) headers; unsafe/WebSocket requests and all `/__devhost__/config/` requests must target loopback or a route this stack owns (`owns_document_url`). Requests with a body require `content-type: application/json` (415 otherwise). Native chat mutations and chat WebSockets always require an `Origin` matching the request authority.
- **Config editor writes (`config_files.rs`):** Allow writes only to listed paths, only when the client IP and every `X-Forwarded-For` entry are loopback, and only after `RuntimeRequest::CheckConfig` passes. Writes trigger no direct reload—the file watcher applies them and health counts completed reloads per source.
- **WebSocket lifecycle:** Drop clients from state and release shared locks _before_ closing (never close under lock). Always send an explicit close code on intentional server closes (`1001` on stack stop so browsers reconnect; `1000` when the stream's subject ended). Subscribe before/under the state lock so snapshots always precede broadcasts. Enforce a 10-second write timeout and drop stalled clients.
- **Streams (`streams.rs`, `resources.rs`):** Serialize health updates under `health_lock` via the watch channel. Resource usage skips running a sampler and returns `404` on `/__devhost__/ws/resources` when all three intervals are `0`, closes open streams with `1000` if reload disables all three, never counts toward devtools injection enablement, and closes clients before joining the sampler on shutdown.
- **Assets & source rebuilds (`assets.rs`, `dev_source.rs`):** Serve `/__devhost__/config.json` with `no-store`; redirect unversioned `inject.js` without caching; serve production versioned entries/chunks/fonts with 1-year immutable caching and asset-only gzip negotiation. Serialize source rebuilds, serve HTTP `503` on failed Redux/style source builds, and keep `src/devtools/dev_source.rs` paths aligned with `scripts/buildDevtoolsBundle.ts` and `build-devtools-bundle`.
- **Native chat (`src/devtools/chat/`):**
  - Map required `chatTarget` (`project` / `devhost`) strictly via `project_context.rs`; never accept browser-supplied filesystem paths.
  - Register chat routes stack-wide (`while_chat_enabled` returns `404` while disabled; existing sessions keep running).
  - Use native Codex app-server and Claude Code `stream-json` protocols without injecting approval/sandbox/system-prompt overrides. Set `CLAUDE_CODE_EMIT_SESSION_STATE_EVENTS=1`, interrupt with `cancel_queued` when advertised, never auto-approve, never resend on `unconfirmed` timeout, and bound PNG/JPEG data-URL attachments to 8 MiB.
  - Store replay in unlinked files under `<state>/tmp/` (`journal.rs`); keep message text, screenshots, tool args/output, and responses out of `activity.rs` summaries.
  - Run `just devhost test --test stack_commands chat` and `devtools::chat` unit tests using `src/devtools/chat/fixture.py`—never invoke live `codex` or `claude` accounts.
- **Live agent activity & running agents:** `agent_activity.rs` must admit ONLY direct `127.0.0.1:<port>` requests (never routed hostnames, which share the app's origin) and strip native tool-call/session IDs. `agents.rs` scans on demand with a 5-second shared snapshot and fixture tests.
