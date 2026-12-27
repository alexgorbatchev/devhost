---
created_on: 2026-12-26 05:23
last_modified: 2026-12-27 10:43
status: current
---

# Native chat and control server contracts

Maintained internal reference for `apps/devhost/src/devtools/` and `apps/devhost/src/devtools/chat/`. Covers request guards, config editor writes, WebSocket lifecycle, health and resource streams, native Codex/Claude chat protocols, and live agent activity.

See also: [On-demand asset development loop](on-demand-assets-dev-loop.md).

## Control server request guards

- Every control request passes `src/devtools/request_guard.rs` (`check_cross_origin`, `serves_request_host`, `is_json_request`).
- Control requests are token-free for trusted local development.
- Unsafe HTTP methods validate `Sec-Fetch-Site` / `Origin`, and WebSocket upgrades validate same-origin headers; never accept arbitrary origins on upgrades.
- Both unsafe/WebSocket requests and every `/__devhost__/config/` request must name a `Host` that is a loopback name or a route this stack owns (`owns_document_url` in `src/services/stack/live.rs`), blocking DNS rebinding against the control port.
- Requests with a body must send `content-type: application/json` (otherwise rejected with HTTP 415).
- A local tool sending no browser headers passes, except on native chat mutations and chat WebSocket attachments, which always require an `Origin` header matching the request authority (a client without one is not a page).
- Config editor writes (`src/devtools/config_files.rs`):
  - Only write paths listed by `config_files.rs`.
  - Only accept writes when the client address and every `X-Forwarded-For` entry are loopback.
  - Only write content that passes manifest/config reload validation (`RuntimeRequest::CheckConfig`).
  - The write starts no reload of its own; the file watcher applies it, and the health configuration payload counts finished reloads per source so the browser knows when the post-save reload completes.

## WebSocket lifecycle and streams

- Never close a WebSocket client while holding a shared server lock: closing waits for in-flight writes and can stall on a dead connection. Remove the client from state under the lock, release the lock, then close.
- Always end intentional server-side closes with an explicit WebSocket close code, never a bare drop (the browser reconnects on any close other than `1000`):
  - Use `1001` (going away) when the stack stops so pages reconnect to the next run.
  - Use `1000` (normal closure) when what the stream served is over (closed chat session, disabled resource usage).
  - Bare close is only for broken connections or browser-initiated closes.
- Snapshot ordering: clients attaching to a chat session or log stream must receive their snapshot before any broadcast. Subscribe before or under the state lock so no events are lost between snapshot and live stream.
- Bound WebSocket writes with a 10-second write timeout so a stalled browser cannot block broadcasters; drop the client on timeout or error.
- Health stream (`src/devtools/streams.rs`): health has no snapshot message; `publish_health` serializes publication under `health_lock` and updates the shared watch channel so new and existing clients stay consistent.
- Resource usage stream (`src/devtools/resources.rs`, `src/devtools/streams.rs`):
  - Follows the health pattern. `[devtools.resources]` resolves per-readout intervals where `0` disables a readout; with all three off, no sampler runs and `/__devhost__/ws/resources` returns `404`.
  - Reload updates sampler intervals and, when all turn off, closes open resource streams with `1000`.
  - Resource readouts do not count toward devtools injection enablement: they appear only when another devtools feature injects the toolbar.
  - Shutdown closes clients before joining the sampler.

## Browser assets and caching

- `/__devhost__/config.json` serves instance configuration with `no-store`; the static `devtools.js` entry fetches it before mounting.
- Unversioned `inject.js` URLs redirect without caching to content-versioned URLs. Production entry URLs, hashed chunks, and fonts use one-year immutable caching; source-mode `inject.js` stays uncached.
- Gzip negotiation applies only to asset responses, preserving native WebSocket handling. Keep generated chunk/font URLs and `src/devtools/assets.rs` aligned.
- The browser build embeds `redux.js` (public host registration), `redux-monitor.js` (upstream inspector), and `redux-monitor.css` (served only to the separate `/__devhost__/redux` document, never the host document). Preserve the full build output graph (emitted chunks, fonts, and `.gz` files) rather than a fixed file count.
- Failed source builds return HTTP `503` for registration/monitor/style assets instead of serving stale files; `inject.js` retains its `DEVHOST COMPILATION ERROR` banner. No Node/desktop runtime is shipped.

## Native chat protocols and session lifecycle

- `[devtools.chat].enabled` and `[devtools.annotations].enabled` independently configure native chat and the context selector. Former annotation actions/adapters and terminal/Vim launch configuration are rejected; external non-Vim IDE links and React source/highlight metadata remain available.
- Chat routes are registered stack-wide and answer `404` while chat is disabled (`while_chat_enabled` in `src/devtools/server.rs`), so reload toggles chat without restart; already-running sessions keep running and keep their sockets.
- Target mapping: every chat endpoint takes a required chat target (`chatTarget` query or `target` in session request) mapped by `src/devtools/project_context.rs` (`project` -> page's routed checkout; `devhost` -> dev-source checkout root, rejected when absent). Never accept a filesystem directory from the browser.
- Harness protocols:
  - Use installed Codex app-server and Claude Code `stream-json` protocols with configured CLI authentication, settings, environment, and selected checkout. Never inject approval, sandbox, or system-prompt overrides. Omitted models preserve native configured defaults; discover selectable models from each native catalog.
  - Codex `turn/completed` with native status `failed` sets session status `error` and retains `turn.error.message` (with a generic fallback when absent). Keep retryable native errors active until completion, clear active turn state on completion, and clear the prior failure on the next turn.
  - Forward active Codex sends via `turn/steer` with expected turn ID, and active Claude sends via streaming input. Keep approvals and interrupts readable while awaiting a send acknowledgement. Retry a steer as a new turn only after explicit native rejection and observed completion.
  - Settle Claude sends on `command_lifecycle`, echo, or error result. Do not gate on `msg_lifecycle_v1` because `system/init` arrives after the first message's frames. A wait expiring after a successful write is `unconfirmed` (never a failure); keep the pending entry for late frames and let the send worker move on.
  - Send `clientUserMessageId` to Codex (RPC response = queued, timeout = unconfirmed). Use the browser's command ID as the native ID when it is a UUID so replay can find it. Never resend: Claude Code silently drops repeated UUIDs and Codex does not dedupe.
  - `CLAUDE_CODE_EMIT_SESSION_STATE_EVENTS=1` is set by `agent-harness` for live Claude sessions. Once `session_state_changed` frames arrive they own session status (a queued message can start immediately after `result`), except `idle` after an error result, which preserves the failure.
  - Interrupt with `cancel_queued` when `interrupt_cancel_queued_v1` is advertised so Stop matches across harnesses. Codex discards pending input on interrupt; Claude Code otherwise runs it. Messages listed in `still_queued` will still run—never resend them.
- Sessions, journal, and activity:
  - Sessions belong to the stack across page reloads and closed tabs. Keep in-flight turns alive, retain exact native events for replay, and expose native session IDs for resume.
  - Closing (`POST /chat/sessions/{id}/close`) and stack shutdown cancel and join owned process groups. Closed sessions remain listed with status `closed` and replay events for resume; starting a session with `resumeId` assigns the native ID immediately and drops closed records for that conversation (never drop a running session).
  - `src/devtools/chat/journal.rs` stores full native replay in private unlinked files under `<state>/tmp/` (`LiveState::scratch_dir`). Stream snapshots under session and socket write locks before live registration; keep final shutdown frames, retain closed-session replay until resume or shutdown, and stop the native process on journal failure.
  - `src/devtools/chat/activity.rs` summarizes activity through `ServiceOutput` and the browser `chat` log stream; keep message text, screenshots, tool arguments/output, and response contents out of summaries, and bound diagnostic lines.
  - Relay native approval and user-input requests without auto-approving. Accept responses only for a currently pending native request ID; publish `pendingRequestIds` with snapshots and state so replay cannot resurrect resolved requests.
  - Append current `[devtools.chat].prompt` as user-message workflow instructions on each send (empty disables; manifest reload takes effect on next send); keep native system prompts and permission settings intact.
  - Validate PNG/JPEG data URL attachments and bound encoded payloads to 8 MiB before forwarding. Never accept browser filesystem paths or remote attachment URLs.
  - `src/devtools/chat/panel.rs` persists dragged chat panel positions atomically in `<state>/chat-panels/<manifest key>.json` (server-side because `localStorage` is per-origin); a damaged file only loses the saved position.

## Live agent activity and running agents

- `src/devtools/agent_activity.rs` serves live transcript events, which can contain sensitive content an agent read. Admit only direct local requests to the control server's own `127.0.0.1:<port>` address (routed hostnames share the app's origin and page scripts could read them). Never relax that guard or expose transcript content on another route.
- Each open stream runs `agent_watcher::run` with `start_at_end`, a checkout filter, and a private state directory under `<state>/tmp/`, stopping its watcher and removing the directory on close. It numbers tool calls per stream (`call`) for call/result pairing and never forwards native tool call or session IDs. Keep the activity test that appends a turn immediately after the first lifecycle frame to prove history is skipped and live events arrive.
- `src/devtools/agents.rs` serves the running agents list through `agent-watcher`'s `Snapshotter`: keep discovery caches between scans, scan only on request, share each snapshot for 5 seconds, and return successful results alongside any partial-failure notice. Exercise handlers with a fixture process snapshot provider.
- Testing: run `just devhost test --test stack_commands chat` and `devtools::chat` unit tests when changing native client protocols. Tests must use fixture harnesses (`src/devtools/chat/fixture.py`), never live `codex` or `claude` accounts.
