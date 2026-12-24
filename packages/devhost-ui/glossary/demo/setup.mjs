// Answers for devhost: every request and stream of the devtools gets made-up data, and nothing reaches a real stack.
import { conversations } from "./conversations.mjs";
import { configFiles, configSchema, harnesses, logs, now, resources, scenes, stack } from "./stack.mjs";
import { activity, readStatusPage } from "./statusPages.mjs";

const streams = new WeakMap();
const session = { id: "conversation", harness: "codex", projectRootPath: stack.config.projectRootPath, status: "idle" };

const readScene = (page) => {
  const { pathname, searchParams: parameters } = new URL(page.url());
  return {
    ...stack,
    ...scenes[pathname === "/pages/activity" ? "agents" : parameters.get("scene")],
    conversation: conversations[parameters.get("conversation") ?? "empty"],
    delivery: parameters.get("delivery") ?? "started",
  };
};

const readHealth = ({ config, configuration, services, stoppedServices, repositories }) => ({
  config,
  configuration,
  services,
  stoppedServices,
  repositories,
});

const readFrames = (events) =>
  events.map((payload, index) => ({
    sequence: index + 1,
    payload,
  }));

/** Reports a change of the stack to the open page, as devhost does when something happens. */
export function report(page, change) {
  streams
    .get(page)
    .get("health")
    .send(JSON.stringify(readHealth({ ...readScene(page), ...change })));
}

/** Points the page's highlight at the component an editor's cursor is in. */
export function moveEditorCursor(page, message) {
  streams.get(page).get("react-highlight").send(JSON.stringify(message));
}

export async function setup(page) {
  const sockets = new Map();
  streams.set(page, sockets);
  await page.clock.setFixedTime(now);

  await page.routeWebSocket(/\/__devhost__\/ws\//, (socket) => {
    const name = new URL(socket.url()).pathname.replace("/__devhost__/ws/", "");
    const send = (message) => socket.send(JSON.stringify(message));
    const scene = readScene(page);
    sockets.set(name, socket);
    if (name === "health") send(readHealth(scene));
    if (name === "logs") send({ type: "snapshot", entries: logs });
    if (name === "resources") send(resources);
    if (name === "agents/activity") for (const event of activity) send(event);
    if (name === "chat") {
      const { events, status = "idle", error, pendingRequestIds = [] } = scene.conversation;
      send({
        type: "snapshot",
        sessionId: session.id,
        session: { ...session, status, error },
        events: readFrames(events),
        pendingRequestIds,
      });
      socket.onMessage((text) => {
        const command = JSON.parse(text);
        if (command.type !== "send") return;
        send({
          type: "command_result",
          sessionId: session.id,
          commandId: command.commandId,
          delivery: scene.delivery,
        });
      });
    }
  });

  await page.route(/\/__devhost__\//, async (route) => {
    const request = route.request();
    const { pathname } = new URL(request.url());
    const scene = readScene(page);
    const answers = {
      "config.json": scene.config,
      agents: { agents: scene.agents },
      worktrees: readHealth(scene),
      "chat/harnesses": { harnesses },
      "chat/sessions": request.method() === "POST" ? session : { sessions: [] },
      "chat/panel": { position: null },
      "config/files": { files: configFiles },
      "config/schema": configSchema,
    };
    const name = pathname.replace("/__devhost__/", "");
    if (name === "config/validate") {
      const line = request.postDataJSON().content.split("\n").indexOf('port = "4100"') + 1;
      const message = 'services.web.port must be a number or "auto"';
      return route.fulfill({ json: { issues: line ? [{ message, line, keyPath: "services.web.port" }] : [] } });
    }
    if (name === "config/save") {
      const [file] = configFiles;
      return route.fulfill({ status: 409, json: { ...file, version: "2" } });
    }
    if (name in answers) return route.fulfill({ json: answers[name] });
    if (/\.(js|css|woff2?)$/.test(name)) return route.continue();
    return route.fulfill({ status: 204 });
  });

  // A status page asks its own address about the service it stands in for.
  await page.route(/\/pages\//, (route) => {
    const request = route.request();
    const action = request.headers()["x-devhost-recovery"];
    if (!action) return route.continue();
    const { recovery } = readStatusPage(new URL(request.url()).pathname.slice("/pages/".length));
    if (action === "probe") return route.fulfill({ status: 503 });
    return route.fulfill({ json: recovery });
  });
}
