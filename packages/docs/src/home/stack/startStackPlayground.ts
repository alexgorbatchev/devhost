import { readRequiredElement } from "../readRequiredElement";
import { INITIAL_HOSTS, SERVICES } from "./constants";
import { createStackSimulation } from "./createStackSimulation";
import { readPageView } from "./readPageView";
import type { ILogLine, IStackState, ServiceHosts, ServiceName, ServicePhase } from "./types";

const saveDelay = 700;
const recentLines = 5;
const phaseLabels: Record<ServicePhase, string> = {
  stopped: "stopped",
  starting: "starting",
  ready: "ready",
  exited: "exited 1",
};

// Connects the playground's markup to a simulated stack: the manifest edits it, and the browser and terminal show it.
export function startStackPlayground(root: HTMLElement): void {
  const log = readRequiredElement(root, "[data-stack-log]", HTMLElement);
  const address = readRequiredElement(root, "[data-stack-address]", HTMLElement);
  const rejection = readRequiredElement(root, "[data-stack-rejection]", HTMLElement);
  const saved = readRequiredElement(root, "[data-stack-saved]", HTMLElement);
  const typo = readRequiredElement(root, "[data-stack-typo]", HTMLButtonElement);
  const power = readRequiredElement(root, "[data-stack-power]", HTMLButtonElement);
  const cart = readRequiredElement(root, "[data-shop-cart]", HTMLElement);
  const status = readRequiredElement(root, "[data-status-page]", HTMLElement);
  const statusTitle = readRequiredElement(status, "[data-status-title]", HTMLElement);
  const statusMessage = readRequiredElement(status, "[data-status-message]", HTMLElement);
  const statusRestart = readRequiredElement(status, "[data-status-restart]", HTMLButtonElement);
  const statusLog = readRequiredElement(status, "[data-status-log]", HTMLElement);
  const apps = Array.from(root.querySelectorAll<HTMLElement>("[data-app]"));
  const inputs = SERVICES.map(({ name }) => readRequiredElement(root, `[data-host="${name}"]`, HTMLInputElement));

  let state: IStackState | undefined;
  let open: ServiceName = "web";
  let cartCount = 0;
  let saveTimer = 0;
  let drawnLine = -1;

  const stack = createStackSimulation({
    schedule: (callback, delay) => {
      const timer = window.setTimeout(callback, delay);
      return () => window.clearTimeout(timer);
    },
    onChange: (next) => {
      state = next;
      draw(next);
    },
  });

  const draw = (next: IStackState): void => {
    const isStopped = SERVICES.every(({ name }) => next.services[name].phase === "stopped");
    root.toggleAttribute("data-stopped", isStopped);
    readRequiredElement(power, "[data-label]", HTMLElement).textContent = isStopped ? "devhost start" : "devhost stop";
    address.textContent = `${next.hosts[open]}.localhost`;
    rejection.hidden = next.rejection === undefined;
    rejection.textContent = next.rejection === undefined ? "" : `configuration reload rejected: ${next.rejection}`;
    readRequiredElement(typo, "[data-label]", HTMLElement).textContent =
      next.rejection === undefined ? "Make a typo" : "Undo the typo";
    for (const { name } of SERVICES) drawService(next, name);
    drawPage(next);
    drawLog(next.log);
  };

  const drawService = (next: IStackState, name: ServiceName): void => {
    const { phase } = next.services[name];
    const row = readRequiredElement(root, `[data-service="${name}"]`, HTMLElement);
    row.dataset.phase = phase;
    readRequiredElement(row, "[data-service-host]", HTMLElement).textContent = `${next.hosts[name]}.localhost`;
    readRequiredElement(row, "[data-service-phase]", HTMLElement).textContent = phaseLabels[phase];
    readRequiredElement(row, "[data-service-open]", HTMLButtonElement).setAttribute(
      "aria-pressed",
      String(name === open),
    );
    const action = readRequiredElement(row, "[data-service-action]", HTMLButtonElement);
    const verb = phase === "exited" ? "Restart" : "Crash";
    action.dataset.action = verb.toLowerCase();
    action.disabled = phase !== "ready" && phase !== "exited";
    readRequiredElement(action, "[data-label]", HTMLElement).textContent = `${verb} ${name}`;
  };

  const drawPage = (next: IStackState): void => {
    const view = readPageView(next, open);
    for (const app of apps) app.hidden = view.kind !== "app" || app.dataset.app !== open;
    status.hidden = view.kind === "app";
    if (view.kind === "app") return;
    status.dataset.kind = view.kind;
    const { service } = view;
    const texts = {
      stopped: ["Nothing is running", "Run devhost start to bring the stack up."],
      starting: [
        `Starting ${service}`,
        "Waiting for the service to pass its health check. This page will reload when it is ready.",
      ],
      exited: [
        `${service} exited`,
        "The process exited with code 1. View its logs below and restart it when you are ready.",
      ],
    } as const;
    [statusTitle.textContent, statusMessage.textContent] = texts[view.kind];
    statusRestart.hidden = view.kind !== "exited";
    statusRestart.dataset.restart = service;
    readRequiredElement(statusRestart, "[data-label]", HTMLElement).textContent = `Restart ${service}`;
    statusLog.textContent = next.log
      .filter(({ source }) => source === service || source?.startsWith(`${service}:`))
      .slice(-recentLines)
      .map(({ text }) => text)
      .join("\n");
  };

  // Adds only the lines that are new, so the terminal keeps its scroll position and a screen reader hears each once.
  const drawLog = (lines: readonly ILogLine[]): void => {
    const added = lines.filter(({ id }) => id > drawnLine);
    if (added.length === 0) return;
    drawnLine = added[added.length - 1].id;
    log.append(...added.map(createLogRow));
    while (log.childElementCount > lines.length) log.firstElementChild?.remove();
    log.scrollTop = log.scrollHeight;
  };

  const openService = (name: ServiceName): void => {
    open = name;
    if (state !== undefined) draw(state);
  };
  const save = (): void => {
    window.clearTimeout(saveTimer);
    const [web, api, admin] = inputs.map((input) => input.value);
    stack.save({ web, api, admin });
    const isRejected = state?.rejection !== undefined;
    saved.textContent = isRejected ? "rejected" : "saved";
    saved.toggleAttribute("data-rejected", isRejected);
  };
  const editHost = (input: HTMLInputElement): void => {
    fitInput(input);
    saved.textContent = "editing…";
    window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(save, saveDelay);
  };

  for (const input of inputs) {
    fitInput(input);
    input.addEventListener("input", () => editHost(input));
    input.addEventListener("change", save);
  }
  typo.addEventListener("click", () => {
    const [web] = inputs;
    const isBroken = state?.rejection !== undefined;
    if (isBroken) setHosts(inputs, state?.hosts ?? INITIAL_HOSTS);
    else web.value = `my ${web.value}`;
    fitInput(web);
    save();
  });
  power.addEventListener("click", () => (root.hasAttribute("data-stopped") ? stack.start() : stack.stop()));
  statusRestart.addEventListener("click", () => {
    const service = readServiceName(statusRestart.dataset.restart);
    if (service !== undefined) stack.restart(service);
  });
  for (const { name } of SERVICES) {
    const row = readRequiredElement(root, `[data-service="${name}"]`, HTMLElement);
    readRequiredElement(row, "[data-service-open]", HTMLButtonElement).addEventListener("click", () =>
      openService(name),
    );
    const action = readRequiredElement(row, "[data-service-action]", HTMLButtonElement);
    action.addEventListener("click", () => {
      if (action.dataset.action === "restart") stack.restart(name);
      else stack.crash(name);
    });
  }
  for (const button of root.querySelectorAll<HTMLButtonElement>("[data-shop-add]")) {
    button.addEventListener("click", () => {
      cartCount += 1;
      cart.textContent = String(cartCount);
      stack.request("api", `POST /cart ${button.dataset.shopAdd} 201`);
    });
  }

  log.replaceChildren();
  new IntersectionObserver(
    ([entry], observer) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      stack.start();
    },
    { threshold: 0.25 },
  ).observe(root);
}

function setHosts(inputs: readonly HTMLInputElement[], hosts: ServiceHosts): void {
  SERVICES.forEach(({ name }, index) => {
    inputs[index].value = hosts[name];
    fitInput(inputs[index]);
  });
}

function fitInput(input: HTMLInputElement): void {
  input.style.width = `${Math.max(input.value.length, 1)}ch`;
}

function readServiceName(value: string | undefined): ServiceName | undefined {
  return SERVICES.find(({ name }) => name === value)?.name;
}

function createLogRow({ source, level, text }: ILogLine): HTMLElement {
  const row = document.createElement("div");
  row.className = "terminal-line";
  if (source === undefined) {
    row.append(createSpan("terminal-prompt", "$ "), text);
    return row;
  }
  const [service] = source.split(":");
  row.dataset.source = service;
  if (level === "ERROR") row.dataset.level = "error";
  row.append(
    createSpan("terminal-source", `[${source}]`),
    " ",
    createSpan("terminal-level", level ?? ""),
    " ",
    createSpan("terminal-text", text),
  );
  return row;
}

function createSpan(className: string, text: string): HTMLSpanElement {
  const span = document.createElement("span");
  span.className = className;
  span.textContent = text;
  return span;
}
