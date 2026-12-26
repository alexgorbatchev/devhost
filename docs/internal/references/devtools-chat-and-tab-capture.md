---
created_on: 2026-12-26 05:23
last_modified: 2026-12-26 05:23
status: current
---

# Devtools agent chat and tab capture contracts

Maintained internal reference for `packages/devhost-ui/src/devtools/features/agentChat/`. Covers assistant-ui integration, shadcn slots, scroll and footer-spacer mechanics, store scoping, delivery states, panel placement, dialogs, and tab sharing/capture pixel confirmation.

See also: [Assistant-ui component library](assistant-ui-components.md) and [Native chat and control server contracts](native-chat-and-control-server.md).

## Assistant-ui, shadcn slots, and scroll anchoring

- Keep React and React DOM type-package versions aligned with `@alexgorbatchev/shadcn`; mismatched type peers cause Bun to resolve duplicate assistant-ui context instances so the production bundle fails to connect native components to their provider. Keep native bundled chat acceptance alongside Vite tests.
- `@alexgorbatchev/shadcn` provides native `Thread` `UserText` and `ComposerActions` slots, `viewportProps`, a `composerInputRef` forwarded to the native composer input, and Capital Case action labels:
  - Keep the native `Thread` renderer and its React lazy boundary for expanded conversations; the default compact view uses native assistant-ui composer, attachment, and message primitives, streaming reasoning, grouped tool calls, and replies.
  - Keep draft and attachment state in the shared runtime across view switches.
  - `ChatUserText` and `ChatComposerActions` (placing Close Conversation and New Conversation beside Share Tab) use those slots without replacing native message, attachment, or send behavior.
  - `useChatComposerFocus` focuses the composer via `composerInputRef`. Preserve slot and focus stories when updating `@alexgorbatchev/shadcn`.
  - Shadcn owns component variants and interaction states; add/fix variants in shadcn rather than overriding locally.
- Scroll anchoring and footer spacer:
  - The native Thread viewport anchors turns at the bottom and follows new replies only while the reader is at the bottom: `useChatScrollPosition` passes persisted `isAtBottom` as `autoScroll` so a reader who scrolled back keeps their place (`RepliesFollowUntilReaderScrollsBack`).
  - Keep flexible empty-thread spacing outside `ThreadPrimitive.ViewportFooter`: it measures its height plus top margin, but its ResizeObserver does not track auto-margin changes as history fills the viewport. The shadcn Thread uses a sibling flex spacer so a stale footer inset cannot pull a restored scroll position to the bottom.
  - Wait for the native runtime to apply replayed message IDs before restoring scroll (its external-store adapter updates in a React effect).
  - Reserve `[data-slot="aui_assistant-message-footer"]` height to match its controls (`calc(var(--ag-control-h) + var(--spacing))`) instead of collapsing `:empty` footers; collapsing shifts scroll position via CSS scroll anchoring when hover/wheel mounts and unmounts `autohide="not-last"` action bars.
- Shadow-root Escape patch: `patches/@assistant-ui%2Freact@0.16.0.patch` makes the native composer's Escape listener read `composedPath()[0]` instead of `event.target` (which sees the shadow host and fails to cancel a running turn). `EscapeInInjectedComposerInterruptsTurn` covers it; remove the patch once upstream reads `composedPath()`.

## Targets, stores, sessions, and deliveries

- Store scoping: chat visibility and chat target (`project` or `devhost`) live in the page's project settings store; conversation settings live in a store scoped by the target's directory, which `App` passes to `PageChat`. When that directory equals the project root, pass the page's own store—two persisted stores with the same scope write the same storage key and overwrite each other.
- The **Chat Directory** switch appears only when `/__devhost__/config.json` provides `devhostSourceRootPath` (`DirectoryToggleSwitchesToDevhostCheckout`).
- Sessions and decisions:
  - Requests acting on shared project state go through `sendMessage` -> `joinRunningSession`: one running session is joined and named; several raise a `ChatDecision`; none falls through to starting one (which raises a decision if a foreign agent is working or waiting in the checkout). Never attach to a process devhost did not start, and never resume a live session. Because the agent list is advisory, a failed scan never blocks chat.
  - Consume native session state, catalog metadata, pending request IDs, and replay events from the control server without inventing models or permissions. Keep approval and question responses explicit.
  - Collapse preserves the conversation; close terminates the owned process via `POST /__devhost__/chat/sessions/<id>/close` and keeps the closed conversation listed so Chat Settings can resume it.
- Queue, attachments, and delivery states:
  - Use assistant-ui's queue for active-turn follow-ups and its image attachment adapter for clipboard PNG/JPEG images. Delivery acknowledgements release the composer without waiting for turn completion. Forward attachment content together with annotated snapshots; keep failed input recoverable and clear queue state when switching conversations.
  - Messages transition through `sending`, `queued`, `started`, `completed`, `cancelled`, `unconfirmed`, and `failed`. `readChatDeliveries` folds native frames into those states so reloaded pages match live ones.
  - Only a definite failure rejects `client.send`, restores the draft, and shows a send error. Unknown outcomes resolve as `unconfirmed` (the agent may have received the message and neither harness dedupes resends). Never resend automatically.

## Panel placement and dialog portals

- `AgentChatPanel` opens at the toolbar edge `DevtoolsToolbar` measures and reports so it aligns with toolbar popups in both positions and when the toolbar wraps (CSS anchors cannot cross top-layer entries that a host modal can relocate).
- `useChatPanelPlacement` owns dragging and persists position on the server per manifest (never `localStorage`, which is per-origin); placement is page layout and does not follow chat target. Because dialogs portaled from the header still bubble React events, start a drag only when the header contains the event target in the DOM.
- Chat's `PortalProvider` targets its own interactive dialog container inside `AnnotationTopLayer` (portaling directly into the passive root inherits `pointer-events: none` and clicks through to the host page). Keep the empty container without a viewport-sized box so the host stays interactive after a dialog closes. Keep shadcn's inherited dialog portal provider inside chat dialogs (such as Chat Settings selects) rather than resetting the container in `ChatSettings`—portaling a previously mounted list beside a modal marks it `aria-hidden` and inert (`CloseKeepsConversationToResume`).

## Tab sharing and snapshot capture

- Tab sharing belongs to the mounted page chat. An explicitly opened share stays active across snapshots and panel collapse; stopping sharing or unmounting releases its tracks.
- Chat sends capture only when an explicit share is active and **Include Tab Snapshot** is enabled; selected metadata and drawings can be sent without an image.
- Every included screenshot waits for **Share Selected Area** or **Share Whole Tab** in the lazy-loaded preview dialog before native send. Crop source pixels on canvas, keep original bounds in page context, forward only the cropped PNG, and keep keyboard coordinate editing available.
- Cancel pending previews on share replacement or chat unmount; a late crop for an older request must never resolve a newer send. Clear accumulated page context only after a successful native send acknowledgement.
- Stream and frame confirmation:
  - When called without a shared stream, the capture helper owns and releases its own stream.
  - Each snapshot owns a cloned video track with a minimum frame rate (preserving the shared track's constraints and lifetime and supplying fresh frames for static tabs).
  - Start native video playback before preparing visibility, then reattach the reader's sink and wait for a frame captured after preparation.
  - Because capture/presentation timestamps alone can still describe pre-visibility pixels, save the initial baseline image and require a significant pixel change in every visible excluded surface rectangle before accepting a prepared frame. Map viewport rectangles to video pixels, clip them, ignore empty/offscreen regions, omit retained annotated surfaces, and compare only those excluded regions so unrelated animation cannot release stale chrome.
  - Portaled `[role=tooltip]` and `[data-slot=tooltip-content]` surfaces are excluded and checked independently of their trigger panels even when annotated chat stays visible—never retain tooltips because an annotation overlaps them. Pressing Send closes its tooltip while fading out, so preparation first waits for tooltip animations to finish and the closed tooltip to unmount (a baseline captured mid-fade would not change enough after hiding).
  - On viewport or video-size change, restore visible surfaces, rebuild the baseline, and re-prepare capture using the same stream. Retries share the 10-second reader deadline and caller cancellation; an unconfirmed surface times out instead of sending stale chrome.
  - Always stop the reader clone on every outcome, and abort in-progress capture on share change or chat unmount.
- Target visibility (`shouldKeepAnnotatedSurfaces`):
  - `devhost` target keeps annotated devhost surfaces visible in capture (excluding annotation tools) across both ordinary and annotation roots.
  - `project` target hides every devhost surface during capture.
- Native tab-capture tests (`*.native.test.ts`, `test-support/nativeTabCapture/`) cover fresh and reused shares with open popovers and modal dialogs.
