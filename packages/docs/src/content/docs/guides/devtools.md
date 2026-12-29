---
title: "The devtools toolbar"
---

<!-- guide-demo -->
<video controls playsinline preload="none" width="1920" height="1080" style="width:100%;height:auto" poster="https://alexgorbatchev.github.io/devhost/demos/devtools.webp" aria-label="devtools demo">
  <source src="https://alexgorbatchev.github.io/devhost/demos/devtools.mp4" type="video/mp4">
  <track kind="captions" src="https://alexgorbatchev.github.io/devhost/demos/devtools.vtt" srclang="en" label="English">
  <a href="https://alexgorbatchev.github.io/devhost/demos/devtools.mp4">Watch the demo video</a>.
</video>
<!-- /guide-demo -->

Check service health, read logs, restart a process, or ask your coding agent for a change without leaving the app. devhost’s optional toolbar brings those controls, Git worktree switching, and host resource usage into the page. Routing works the same with or without it.

## Turn it on or off

The toolbar appears when at least one devtools feature is on, and most are on by default:

| Setting                               | Default | Adds                                                            |
| ------------------------------------- | ------- | --------------------------------------------------------------- |
| `[devtools.status].enabled`           | `true`  | Service status, the Services panel, and the crash recovery view |
| `[devtools.logs].enabled`             | `true`  | The [Logs button](#service-logs)                                |
| `[devtools.chat].enabled`             | `true`  | [Chat with your coding agent](../annotations/)                  |
| `[devtools.annotations].enabled`      | `true`  | Element selection and drawing for chat                          |
| `[devtools.editor].enabled`           | `true`  | [Open component source](#open-component-source)                 |
| `[devtools.externalToolbars].enabled` | `true`  | [Third-party devtools](#third-party-devtools) launchers         |
| `[devtools.configEditor].enabled`     | `false` | The [config editor](#config-editor)                             |
| `[devtools.resources].enabled`        | `true`  | [CPU, RAM, and disk readouts](#host-resource-usage)             |

With all of them off except `resources`, devhost injects nothing. Startup and recovery pages work either way. Every setting applies to open pages as soon as you save the manifest.

Document injection preserves HTML's original character encoding, decodes gzip and deflate before adding the toolbar, inserts the toolbar before the last closing body tag (including mixed-case tags), and accepts documents larger than 64 MiB. Other content encodings pass through without injection.

## The toolbar

The toolbar sits at the bottom-right corner of the page. Set `[devtools.status].position = "top-right"` to move it up. It shows the stack name, service health, **Logs**, **Chat**, **Worktrees**, launchers for third-party devtools, and the readouts.

- On a phone or in a narrow window, tap the **dh** badge to open the controls. The active branch is at the top, followed by service health, host usage, and available tools. Open **Inspectors** to see the detected third-party devtools. The badge shows the repository name when devhost knows which repository serves the page. Tap outside the popup or press **Escape** to close it.
- In a wider window, click the stack name to collapse the toolbar to its mark and a health dot. Click the mark to expand it again. Your browser remembers the choice across reloads for each project directory and site origin.

The toolbar stays out of your page's way:

- Clicks around it reach your page, and its styles never mix with your page's styles.
- It stays above your page's popovers and modal dialogs, and chat keeps working while a modal is open.
- Keys you type into it, such as in the chat composer, never trigger your page's shortcuts. Click the page to give it the keyboard back.
- devhost's own pages, such as the recovery page and rendered Markdown, leave room for it, so their last lines always scroll clear.
- Error notices have a **Copy to clipboard** action. If the browser blocks clipboard access, the notice leaves the error text available to select and copy.
- **Chat** stays highlighted while the chat panel is open.

## Hot reload notice

With chat on, a page served with hot reloading shows a notice under the toolbar, because agent edits can then refresh the page while you use it. devhost recognizes these clients:

| Client  | How the page shows it                                       |
| ------- | ----------------------------------------------------------- |
| Vite    | The page loaded `/@vite/client`                             |
| Next.js | The development overlay's `nextjs-portal` element           |
| Bun     | Bun's development script, absent with `hmr: false`          |
| webpack | A global starting with `webpackHotUpdate`, the default name |

**Disable Reloads** opens chat and asks your agent, in the **Project** directory, to turn off hot module replacement, automatic page reloads, and server restarts on file changes. It sends without selected elements, drawings, or a screenshot, and the agent changes the configuration through its usual approvals. If one conversation is running in the project the request joins it, and chat names it; if several are, chat asks which one, because the request changes shared configuration; with none running it starts one. The notice stays hidden until the next page load, and through later loads while the agent still has the request, since its own edits can reload the page. It does not return once the page loads without the client. If the message cannot be delivered, chat shows why and the notice comes back.

**Dismiss** hides the notice for this project and page origin in this browser.

The notice means the client loaded, not that it is connected: a Vite server started with `server.ws: false` still shows it. Other tools, and a custom webpack `output.hotUpdateGlobal`, show no notice.

## Reload hold

Agent edits can make a dev server reload the page under you. **Hold Reloads** in the toolbar stops that, and it is on by default. It needs no agent and no change to your project's configuration, and it works with any dev server that reloads through `location.reload()`, including when the server restarts.

When something tries to reload the page, a small **Reload blocked** notice appears beside the toolbar. **Reload** applies it; dismissing it keeps working on the current page, and the next reload raises it again.

- Your browser's own refresh is never held, and neither are devhost's own reloads, such as after switching a worktree.
- A script's reload looks the same whoever asks for it, so your application's own `location.reload()` is held too, for example after signing out. Use **Reload** on the notice, or turn the hold off.
- Hot module replacement is not held: components still update in place. To stop that too, use [**Disable Reloads**](#hot-reload-notice).
- The choice is saved for this project and page origin in this browser. Browsers without the Navigation API have no toggle.

## Running agents

When coding agents are running in this checkout, the toolbar shows how many, with a spinner while any of them works. It lists Claude Code, Codex, Pi, and OpenCode agents, including ones you started in a terminal. Open it for each agent's harness, state, name, subdirectory (omitted for an agent at the checkout root), and last activity; the agent chat is talking to is marked **this chat**. Agents working in a subdirectory count, and an agent's own subagents do not.

| State                  | Meaning                                                 |
| ---------------------- | ------------------------------------------------------- |
| Working                | The agent is on a turn                                  |
| Waiting for approval   | Claude Code is waiting for you to approve something     |
| Idle                   | The agent's process is running, but it is doing nothing |
| Running, state unknown | The process is running and its harness records no state |

Codex does not record pending approvals, so a Codex agent waiting for one reads as working. Pi and OpenCode record no state. The list needs `[devtools.chat].enabled`, refreshes every ten seconds while the page is visible, and only reports: it cannot send anything to an agent.

**Watch Live Activity** opens a separate page that shows the checkout's agents the way a chat app shows conversations: sessions on the side, marked when one needs approval, and the selected one as a transcript. Prompts appear as your messages and replies as the agent's; tool calls fold into groups and read like `Bash(git status)`, marked done or failed, and open to their arguments and output; reasoning stays collapsed. The transcript follows new activity unless you have scrolled back. It shows only what happens after the page opens, and nothing can be sent from it. Watching stops when you close that page. It opens at `http://127.0.0.1:<port>`, not on your app's hostname, because transcripts can contain anything an agent read, including secrets, and any script on your app's pages could otherwise read them.

## Services panel

Open the Services panel from the toolbar:

- Services with a hostname open in a new tab; when a group has both routed and unrouted services, it splits them into **Applications** and **Services**.
- When Git worktrees are active, services are grouped into per-repository cards with an up/total count; services outside any repository appear under **Other**.
- Each managed service has a restart control. External services are tagged `external`.
- Services whose `watch` paths changed are marked `changed`. The reload icon next to the toolbar's `changed` badge restarts them without opening the panel. macOS can drop a file event while its file event service is overloaded, so devhost looks at a folder again for about two seconds after any change in it. If macOS reports nothing at all for a folder, the service is not marked; restart it yourself.
- **Restart Changed** restarts the changed services. When none changed, the button names the one service it restarts instead, such as **Restart api**: the service serving the page you are on, or the primary service when no managed service serves the page. Its shortcut is **Alt+Ctrl+R**; set `[devtools.shortcuts].restartServices` to change it.
- **Restart Stack** restarts every managed service with new automatic ports.
- **Stopped services** appears when you [started only part of the stack](../stack-lifecycle/#start-part-of-a-stack); **Start** starts one of them.

When the page's own service crashes, or one it depends on, a full-screen view shows the exit code and logs with a **Restart** button. Any other crash only turns its row red here. See [Restarts and recovery](../../stacks/recovery/) for what each restart does.

The **Worktrees** button switches the stack to another Git checkout; see [Git worktrees](../../stacks/worktrees/).

## Service logs

Click the terminal icon (**Logs**) in the toolbar to open a full-screen overlay with live output from every service. It opens at the latest line and follows new output while you stay at the bottom. Scroll up to read earlier lines. Each line shows its service name, preserves terminal colors, and marks error output. Press **Escape** or click **Close** to return to the page.

The button is enabled by default. To hide it, set:

```toml
[devtools.logs]
enabled = false
```

Devhost still accepts the older `[devtools.minimap].enabled` setting. When both specify `enabled`, `[devtools.logs]` takes precedence. Crash recovery still shows logs when the status feature is enabled.

## Host resource usage

The toolbar shows how busy the machine running devhost is:

| Readout  | Measures                                                               | Read every |
| -------- | ---------------------------------------------------------------------- | ---------- |
| **CPU**  | Share of all logical CPUs that was busy since the last reading         | 2 seconds  |
| **RAM**  | Memory in use, out of the memory installed                             | 2 seconds  |
| **Disk** | Space used across fixed local disks, out of the space available to you | 1 minute   |

A bar turns amber at 70% and red at 90%. Narrow windows show the percentage inside the toolbar popup. Hover a readout for the numbers behind it, such as `RAM: 9.8 of 32 GB used`. On Linux, disk usage leaves out USB, removable, and loop-mounted drives; on macOS it reports the startup disk.

Change what is shown and how often:

```toml
[devtools.resources]
pollInterval = "5s" # all three readouts

[devtools.resources.cpu]
pollInterval = "1s" # just this one

[devtools.resources.memory]
enabled = false # hide one readout
```

`pollInterval` is a duration of at least `"250ms"`, such as `"500ms"`, `"5s"`, or `"1m"`. A readout uses its own value, then the shared one, then its default. `[devtools.resources].enabled = false` hides all three and stops sampling.

A readout that devhost cannot read is hidden, and devhost logs the reason once. All three hide while the page has lost its connection to devhost, so a stale number never passes for a current one.

## Config editor

The config editor lets you edit the stack's manifests and `config.toml` in the browser, and applies each save through [hot reload](../../stacks/hot-reload/). It is off by default, because a manifest decides which commands devhost runs:

```toml
[devtools.configEditor]
enabled = true
```

**Config** in the toolbar then opens the editor. Its **File** list holds:

- the root manifest (after a worktree switch, the one in the selected checkout),
- every manifest its `includes` reach,
- the machine-wide `config.toml`, which the editor creates if it does not exist, including its parent directory.

As you type, devhost runs the same checks as a reload: TOML syntax, allowed settings and values, dependency cycles, ports, and working directories. Problems are marked on their line and listed below the text. The editor completes table names, keys, and fixed-choice values; press **Ctrl+Space** (**Option+I** on macOS) to list completions.

**Save** (**Meta+S** on macOS, **Ctrl+S** elsewhere) writes the file only when it passes the checks, then reports **Saved and applied.** once the reload finishes, or why the reload was rejected. Unsaved changes stay with each file while you switch files or close the window; **Revert** discards them.

- If the file changed on disk after the editor opened it, the save is refused with **The file changed on disk**. **Load from disk** replaces your changes with the version on disk.
- Only a browser on the same machine can save, even when Caddy listens on all interfaces.
- Saving keeps the file's permissions, and a symbolic link keeps pointing at its target.

### Rejected reloads

When a save of a manifest or `config.toml` is rejected, from the editor or any other program, the toolbar shows the reason under it until a later save is accepted. With the editor on, **Edit** in that notice opens the file and **Config** turns red.

## Open component source

**Alt + right-click** on an element opens its React component's source file in your editor and copies the path. It needs a development build that exposes source locations, and opens the file in the selected worktree.

```toml
[devtools.editor]
ide = "vscode" # or "vscode-insiders", "cursor", "webstorm"
```

devhost opens the editor through its URL handler. To highlight the element under your editor's cursor instead, see [Highlight source locations](../react-highlight/).

## Third-party devtools

The toolbar collects the launcher buttons of devtools your app already mounts, so they stop covering your page. Each integration has its own setup page:

- [Redux Toolkit and Zustand](../../integrations/redux/)
- [TanStack](../../integrations/tanstack/)
- [Vue DevTools](../../integrations/vue/)
- [React Hook Form](../../integrations/react-hook-form/)
- [Jotai](../../integrations/jotai/)

Set `[devtools.externalToolbars].enabled = false` to leave their launchers alone.

## Under the hood

The toolbar talks to the stack through routes under `/__devhost__/` on your app's own hostname; your app never sees those requests. See the [Control API](../../reference/control-api/) for the endpoints, caching, and request rules.
