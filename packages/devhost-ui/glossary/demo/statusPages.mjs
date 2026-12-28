// The pages devhost serves itself, in the data its server writes into them.
import { now, repository } from "./stack.mjs";

const recovery = {
  stack: "fernhill",
  service: "web",
  phase: "failed",
  title: "web exited",
  message: "The service exited with code 1.",
  address: "127.0.0.1:4173",
  canRestart: true,
  repositories: [],
  logs: [
    "$ vite --port 4173",
    "VITE ready in 412 ms",
    "GET / 200 18 ms",
    "error: Could not resolve ./PlantCard from src/Shop.tsx",
    "    at src/Shop.tsx:4:27",
    "exited with code 1",
  ],
};
const recoveryPage = (state) => ({
  kind: "recovery",
  status: 503,
  title: state.title,
  message: state.message,
  recovery: state,
});

const shortManifest = `name = "fernhill"

[services.web]
command = ["bun", "run", "dev"]
port = "auto"
host = "fernhill"
`;

const running = {
  id: "fernhill",
  name: "fernhill",
  pid: 4310,
  directory: "/projects/fernhill",
  manifestPath: "/projects/fernhill/devhost.toml",
  startedAt: "2026-03-12T09:02:00Z",
  error: "",
  services: [
    { name: "web", directory: "/projects/fernhill/web", status: "Running", urls: ["https://fernhill.localhost/"] },
    { name: "api", directory: "/projects/fernhill/api", status: "Running", urls: ["https://fernhill.localhost/api/"] },
    { name: "worker", directory: "/projects/fernhill/worker", status: "Exited", urls: [] },
  ],
  configs: [{ path: "/projects/fernhill/devhost.toml", kind: "manifest", content: shortManifest, error: "" }],
};
const silent = {
  ...running,
  id: "gift-cards",
  name: "gift-cards",
  pid: 4821,
  directory: "/projects/worktrees/gift-cards",
  manifestPath: "/projects/worktrees/gift-cards/devhost.toml",
  error: "the control server is not available",
  services: [],
  configs: [],
};

const notes = `---
title: Watering guide
status: current
updated: 2026-03-10
---

# Watering guide

Most plants die of kindness. Check the soil **before** you water.

| Plant | Summer | Winter |
| --- | --- | --- |
| Boston Fern | every 3 days | weekly |
| Snake Plant | every 2 weeks | monthly |

- [x] Pots with drainage
- [ ] Rain water
`;
const crumbs = [
  { name: "fernhill", href: "/" },
  { name: "guides", href: "/guides/" },
];

const pages = {
  "not-found": {
    kind: "not-found",
    status: 404,
    title: "Route not found",
    message: "No active devhost route matched this hostname.",
    routes: [
      { host: "fernhill.localhost", url: "https://fernhill.localhost/" },
      { host: "gift-cards.localhost", url: "https://gift-cards.localhost/" },
    ],
  },
  unavailable: {
    kind: "unavailable",
    status: 502,
    title: "Service unavailable",
    message: "The backend for this hostname is not reachable. Its stack may have stopped.",
  },
  starting: recoveryPage({
    ...recovery,
    phase: "starting",
    title: "Starting web",
    message: "Waiting for the service to become healthy.",
    canRestart: false,
    logs: recovery.logs.slice(0, 1),
  }),
  exited: recoveryPage(recovery),
  idle: {
    kind: "idle",
    status: 503,
    title: "Stack timed out",
    message: "",
    idle: {
      stack: "fernhill",
      lastActivity: Date.parse("2026-03-12T09:02:00Z"),
      stoppedAt: Date.parse("2026-03-12T10:02:00Z"),
      timeoutMillis: 3_600_000,
    },
  },
  worktrees: recoveryPage({ ...recovery, repositories: [repository] }),
  stacks: { kind: "stacks", status: 200, title: "Running stacks", message: "", query: "", stacks: [running, silent] },
  "no-stacks": { kind: "stacks", status: 200, title: "Running stacks", message: "", query: "", stacks: [] },
  directory: {
    kind: "files",
    status: 200,
    title: "guides",
    message: "",
    files: {
      markdown: false,
      source: "",
      breadcrumbs: [crumbs[0], { name: "guides", href: "" }],
      entries: ["photos/", "repotting.md", "watering.md"].map((name) => ({ name, href: name })),
    },
  },
  markdown: {
    kind: "files",
    status: 200,
    title: "watering.md",
    message: "",
    files: { markdown: true, source: notes, breadcrumbs: [...crumbs, { name: "watering.md", href: "" }] },
  },
  activity: { kind: "agent-activity", status: 200, title: "Agent activity", message: "" },
};

export const readStatusPage = (name) => pages[name];

const event = (seconds, more) => ({
  harness: "codex",
  pid: 5188,
  timestamp: now.getTime() - 60_000 + seconds * 1000,
  ...more,
});

/** What the agents do while the activity page is open. */
export const activity = [
  {
    harness: "claude-code",
    pid: 5120,
    timestamp: now.getTime() - 120_000,
    eventType: "message",
    role: "user",
    text: "Send an email when a gift card is used.",
  },
  event(0, { eventType: "message", role: "user", text: "The cart total ignores the discount. Fix it." }),
  event(4, {
    eventType: "message",
    role: "assistant",
    text: "The discount is applied after rounding. I will check the tests.",
  }),
  event(6, { eventType: "tool_call", toolName: "Bash", toolInput: { command: "bun test cart" }, call: 1 }),
  event(9, { eventType: "tool_result", toolName: "Bash", call: 1, exitCode: 0, text: "12 pass, 0 fail" }),
  event(12, { eventType: "message", role: "assistant", text: "Fixed: the total now rounds once, after the discount." }),
];
