// The made-up project every picture shows: the stack "fernhill" and what devhost would report about it.

/** The clock of every picture. */
export const now = new Date("2026-03-12T10:30:00Z");

const root = "/projects/fernhill";
const names = ["web", "api", "worker"];

export const config = {
  annotationEnabled: true,
  chatEnabled: true,
  componentEditor: "vscode",
  configEditorEnabled: false,
  controlOrigin: "http://127.0.0.1:4300",
  devhostSourceRootPath: "",
  editorEnabled: true,
  externalToolbarsEnabled: true,
  homeDirectoryPath: "",
  logsEnabled: true,
  position: "bottom-right",
  primaryService: "web",
  projectRootPath: root,
  resourcesEnabled: true,
  routedServices: [{ host: "127.0.0.1", path: "/", serviceName: "web", dependencies: ["api"] }],
  stackName: "fernhill",
  statusEnabled: true,
};

const web = { name: "web", managed: true, status: true, url: "https://fernhill.localhost/" };
const api = { name: "api", managed: true, status: true, url: "https://fernhill.localhost/api/" };
const worker = { name: "worker", managed: true, status: true };
const database = { name: "database", managed: false, status: true };

export const services = [web, api, worker, database];

const worktree = (branch, path, more) => ({
  branch,
  path,
  head: "4f9d2c17",
  detached: false,
  available: true,
  ...more,
});

export const repository = {
  id: "fernhill",
  name: "fernhill",
  defaultBranch: "main",
  configuredPath: root,
  selectedPath: root,
  runningPath: root,
  serviceNames: names,
  switching: false,
  worktrees: [
    worktree("main", root),
    worktree("checkout-redesign", "/projects/worktrees/checkout-redesign"),
    worktree("gift-cards", "/projects/worktrees/gift-cards", {
      available: false,
      reason: "Another devhost stack is using this checkout.",
      owners: [
        {
          id: "gift-cards",
          name: "gift-cards",
          pid: 4821,
          manifestPath: "/projects/worktrees/gift-cards/devhost.toml",
          urls: ["https://gift-cards.localhost/"],
        },
      ],
    }),
  ],
};

const lines = [
  ["database", "\u001b[32mready\u001b[0m to accept connections"],
  ["api", "listening on http://127.0.0.1:4100"],
  ["web", "\u001b[1mVITE\u001b[0m ready in 412 ms"],
  ["worker", "waiting for jobs on queue \u001b[36morders\u001b[0m"],
  ["web", "GET / \u001b[32m200\u001b[0m 18 ms"],
  ["api", "GET /plants \u001b[32m200\u001b[0m 7 ms"],
  ["api", "GET /cart \u001b[32m200\u001b[0m 4 ms"],
  ["worker", "job 1841 order.confirmed sent in 230 ms"],
  ["api", "POST /checkout \u001b[31m500\u001b[0m payment provider timed out", "stderr"],
  ["api", "  at charge (src/payments.ts:48:11)", "stderr"],
  ["web", "GET /cart \u001b[32m200\u001b[0m 11 ms"],
  ["api", "GET /plants?sort=price \u001b[32m200\u001b[0m 9 ms"],
  ["worker", "job 1842 stock.updated done in 41 ms"],
  ["web", "hmr update /src/PlantCard.tsx"],
];

export const logs = Array.from({ length: 84 }, (_, index) => {
  const [serviceName, line, stream = "stdout"] = lines[index % lines.length];
  return { id: index + 1, serviceName, line, stream };
});

const gigabyte = 1_000_000_000;

export const resources = {
  cpu: { cores: 8, percent: 34 },
  memory: { percent: 74, usedBytes: 23.7 * gigabyte, totalBytes: 32 * gigabyte },
  disk: { percent: 92, usedBytes: 471 * gigabyte, totalBytes: 512 * gigabyte },
};

const minutesAgo = (minutes) => now.getTime() - minutes * 60_000;

export const agents = [
  {
    key: "claude-code:5120",
    harness: "Claude Code",
    name: "gift card emails",
    state: "waiting",
    subdirectory: "worker",
    lastActivity: minutesAgo(2),
    isOwned: false,
  },
  {
    key: "codex:5188",
    harness: "Codex",
    name: "cart totals",
    state: "working",
    subdirectory: ".",
    lastActivity: minutesAgo(0),
    isOwned: false,
  },
  {
    key: "codex:4977",
    harness: "Codex",
    name: "release notes",
    state: "idle",
    subdirectory: ".",
    lastActivity: minutesAgo(48),
    isOwned: false,
  },
];

export const manifest = `name = "fernhill"

[services.web]
primary = true
command = ["bun", "run", "dev"]
port = "auto"
host = "fernhill"
dependsOn = ["api"]
watch = ["src/"]

[services.api]
command = ["bun", "run", "server.ts"]
port = "auto"
host = "fernhill"
path = "/api/*"

[services.api.health]
http = "/health"

[services.worker]
command = ["bun", "run", "worker.ts"]
health = { process = true }
`;

export const configFiles = [
  { path: `${root}/devhost.toml`, kind: "manifest", version: "1", content: manifest },
  { path: "/etc/devhost/config.toml", kind: "config", version: "1", content: "[caddy]\nhttpsPort = 443\n" },
];

export const configSchema = {
  manifest: {
    tables: {
      "": ["name", "services", "groups", "devtools", "worktrees", "includes"],
      "services.*": ["command", "cwd", "dependsOn", "env", "health", "host", "path", "port", "primary", "watch"],
      "services.*.health": ["http", "interval", "process", "retries", "tcp", "timeout"],
    },
    values: { "services.*.primary": ["true", "false"] },
  },
  config: { tables: { "": ["caddy"], caddy: ["bindHost", "http", "httpsPort"] }, values: {} },
};

export const harnesses = [
  {
    id: "codex",
    label: "Codex",
    available: true,
    models: [{ id: "standard", label: "Standard", description: "Balanced speed and depth" }],
  },
  {
    id: "claude-code",
    label: "Claude Code",
    available: true,
    models: [{ id: "standard", label: "Standard", description: "Balanced speed and depth" }],
  },
];

/** What a scene changes about the stack. The page's address names the scene: `/?scene=changed`. */
export const scenes = {
  changed: { services: [web, { ...api, dirty: true }, { ...worker, dirty: true }, database] },
  failed: {
    services: [web, api, { ...worker, status: false, exitCode: 1 }, database],
  },
  crashed: { services: [web, { ...api, status: false, exitCode: 1 }, worker, database] },
  restarting: { services: [web, { ...api, restarting: true }, worker, database] },
  partial: { services: [web, api], stoppedServices: [{ name: "storybook" }, { name: "worker" }] },
  switching: { repositories: [{ ...repository, switching: true }] },
  worktreeError: {
    services: [{ ...web, status: false }, { ...api, status: false }, { ...worker, status: false }, database],
    repositories: [
      {
        ...repository,
        selectedPath: "/projects/worktrees/checkout-redesign",
        runningPath: "",
        error: "Service web did not become ready in /projects/worktrees/checkout-redesign.",
      },
    ],
  },
  agents: { agents },
  editor: { config: { ...config, configEditorEnabled: true } },
  mobileControls: {
    agents,
    config: { ...config, configEditorEnabled: true },
    services: [web, { ...api, dirty: true }, worker, database],
  },
  rejected: {
    config: { ...config, configEditorEnabled: true },
    configuration: [
      { source: "manifest", reloads: 2, error: 'devhost.toml line 13: services.api.port must be a number or "auto"' },
    ],
  },
  devhost: { config: { ...config, devhostSourceRootPath: "/projects/devhost" } },
};

export const stack = {
  agents: [],
  config,
  configuration: [],
  repositories: [repository],
  services,
  stoppedServices: [],
};
