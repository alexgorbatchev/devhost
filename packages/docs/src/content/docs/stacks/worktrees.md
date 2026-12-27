---
title: "Git worktrees"
---

Try another branch in the browser without manually stopping and relaunching every service. The toolbar’s **Worktrees** button switches a repository’s services to another checkout, such as a linked feature worktree, and restarts them there.

Worktree switching is on by default and needs `git` on your `PATH`. To turn it off:

```toml
[worktrees]
enabled = false
```

## Switch checkouts

1. Open **Worktrees** in the toolbar. The button shows the current branch, or the short commit ID for a detached checkout.
2. When the stack runs services from several repositories, choose one with **Repository**.
3. Pick a checkout. **Find worktree** filters by branch, path, or commit ID. The search and action buttons stay visible while you scroll through the list.
4. Press **Switch and restart stack**.

devhost validates the target first. If its manifest is invalid, the current stack keeps running. Otherwise it stops every managed service, loads the target checkout's manifest and includes, starts the services there, and reloads the page at the same URL. If that URL no longer has a route, the 404 page lists the routes that do. If the new services fail to start, devhost tries to restore the previous checkout.

If that restore fails too, the repository's services stay stopped, each one's recovery page shows the error, and restarting any of them retries the whole repository. A service that fails during an ordinary `devhost start` stops nothing else: the repository's other services keep running, and **Restart** retries the one that failed.

The stack takes all of the target manifest's settings, including its `name` and its services, which can differ from the checkout you left. The terminal logs the source and target checkout before and after a switch.

devhost remembers the selection for each root manifest path and restores it on the next `devhost start`.

If the saved worktree's manifest is invalid at that moment, the repository's services stay stopped and the picker shows the error. Fix the manifest, then open **Worktrees** and press **Retry** with that worktree selected. Opening the picker or pressing **Refresh** marks the fixed worktree available again but starts nothing; **Retry** starts the services. Restarting any of the stopped services does the same as **Retry**: it restarts the whole stack in the saved worktree. If the manifest is still invalid, the restart fails and the services stay stopped.

## How devhost finds the target manifest

devhost uses the manifest at the same path relative to the repository in the target checkout. When your root manifest lives outside the repository, it looks for a manifest with the same file name at the target checkout's root. A checkout with no manifest of its own uses the one of the stack that owns it.

Keep every service of one repository pointing into the same checkout: its `cwd` values should all resolve inside one worktree.

## Checkouts you cannot pick

- **unavailable**: the checkout's manifest is missing or invalid, or a service directory is missing. Click the badge for the reason. The checkout the stack runs is never unavailable for these reasons: [hot reload](../hot-reload/#when-an-edit-is-rejected) checks its manifest, and an edit it rejects leaves the services running.
- **in use**: another running stack uses that checkout's manifest. Click the badge to see that stack's name, PID, and manifest. **Open stack** opens one of its pages on Caddy's current HTTPS port, and **Stop stack** stops it so you can switch.
- Repositories with an external service (`managed = false`) cannot switch to a linked worktree, and say why. If you add one while a worktree is saved, the next start leaves the repository's services stopped. Bring them back with **Return to configured checkout** in the picker, or with **Switch worktree** on a recovery page. devhost then uses the configured checkout on later starts.

The fork icon on **Worktrees** turns red when the selected checkout is unavailable or a repository reports an error. Open the panel for details.

## New and deleted worktrees

devhost looks for added and deleted worktrees when you open the picker or press **Refresh**. Deleting a worktree the stack does not use restarts nothing.

If the running checkout was deleted or Git no longer lists it, devhost stops only that repository's services and shows a recovery error. Nothing else a refresh finds stops a service. Pick an available checkout to bring them back; devhost does not fall back to another checkout by itself. Until then, editor links and new chat conversations for that repository are blocked. Other repositories keep running.

## What follows the selected checkout

- Hot reload watches the selected checkout's manifest and includes.
- Relative `watch` paths follow the checkout; absolute ones do not.
- Editor source links open files in the selected checkout.
- New chat conversations start in the selected checkout. Existing conversations stay in the directory they started in, so start a new one after switching.
- On startup and recovery pages, open **Checkout** to see available worktrees and their paths. Choose one and click **Switch worktree**. **Refresh worktrees** is available even when the toolbar is off.

## Several worktrees at once

Each worktree can run its own stack at the same time when their hostnames and fixed ports differ. `devhost stop --worktrees` stops all of them; see [Stop every worktree of a repository](../../guides/stack-lifecycle/#stop-every-worktree-of-a-repository).
