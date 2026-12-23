import { readRequiredElement } from "../readRequiredElement";
import { describeElement } from "./describeElement";
import { listDemoRequests } from "./listDemoRequests";
import type { IDemoRequest } from "./types";

interface IEdit {
  element: HTMLElement;
  // The element's style attribute before the edit, or null when it had none.
  previousStyle: string | null;
}

const markerLimit = 4;
const editDelay = 650;
const replyDelay = 1300;
// Room kept between a marked element and the chat panel, so what stands next to the element shows as well.
const panelClearance = 96;

// Lets a visitor mark elements of this page and send a scripted request about them, as devhost's chat does with a
// real agent. Everything happens in the page: no agent runs and nothing is sent.
export function startAnnotations(root: HTMLElement): void {
  const layer = readRequiredElement(root, "[data-annotation-layer]", HTMLElement);
  const hover = readRequiredElement(layer, "[data-annotation-hover]", HTMLElement);
  const hoverLabel = readRequiredElement(hover, "[data-annotation-hover-label]", HTMLElement);
  const panel = readRequiredElement(root, "[data-chat-panel]", HTMLElement);
  const chatToggle = readRequiredElement(root, "[data-chat-toggle]", HTMLButtonElement);
  const context = readRequiredElement(panel, "[data-chat-context]", HTMLElement);
  const hint = readRequiredElement(panel, "[data-chat-hint]", HTMLElement);
  const payload = readRequiredElement(panel, "[data-chat-payload]", HTMLDetailsElement);
  const payloadText = readRequiredElement(payload, "pre", HTMLElement);
  const requests = readRequiredElement(panel, "[data-chat-requests]", HTMLElement);
  const transcript = readRequiredElement(panel, "[data-chat-transcript]", HTMLElement);
  const undo = readRequiredElement(panel, "[data-chat-undo]", HTMLButtonElement);
  const selectButtons = Array.from(document.querySelectorAll<HTMLButtonElement>("[data-select-elements]"));
  const introduction = readRequiredElement(document, "[data-annotation-introduction]", HTMLElement);

  let marked: HTMLElement[] = [];
  let edits: IEdit[] = [];
  let isSelecting = false;
  let isWorking = false;
  let isIntroduced = false;
  let isUsed = false;

  const isPickable = (target: EventTarget | null): target is HTMLElement =>
    target instanceof HTMLElement &&
    !root.contains(target) &&
    target.closest("[data-select-elements]") === null &&
    target !== document.body &&
    target !== document.documentElement &&
    target.localName !== "main";

  // The toolbar arrives with the section that explains it, and stays wherever the visitor goes once they use it.
  const drawToolbar = (): void => {
    isUsed ||= isSelecting || !panel.hidden;
    root.toggleAttribute("data-shown", isUsed || isIntroduced);
  };
  const setSelecting = (next: boolean): void => {
    isSelecting = next;
    document.documentElement.toggleAttribute("data-selecting", next);
    selectButtons.forEach((button) => {
      readRequiredElement(button, "[data-label]", HTMLElement).textContent = next
        ? "Stop selecting"
        : "Select elements";
    });
    if (!next) hover.hidden = true;
    drawToolbar();
  };
  const setOpen = (next: boolean): void => {
    panel.hidden = !next;
    chatToggle.setAttribute("aria-expanded", String(next));
    drawToolbar();
  };
  const showHover = (element: HTMLElement): void => {
    hover.hidden = false;
    placeBox(hover, element);
    hoverLabel.textContent = describeElement(element).element;
  };

  const drawMarkers = (): void => {
    layer.querySelectorAll("[data-marker]").forEach((marker) => marker.remove());
    layer.append(
      ...marked.map((element, index) => {
        const marker = document.createElement("div");
        marker.className = "annotation-marker";
        marker.dataset.marker = String(index + 1);
        const number = document.createElement("span");
        number.textContent = String(index + 1);
        marker.append(number);
        placeBox(marker, element);
        return marker;
      }),
    );
  };
  const drawPanel = (): void => {
    const descriptions = marked.map(describeElement);
    hint.hidden = marked.length > 0 || transcript.childElementCount > 0;
    context.replaceChildren(
      ...descriptions.map(({ element }, index) => {
        const item = document.createElement("li");
        const number = document.createElement("span");
        number.className = "chat-marker";
        number.textContent = String(index + 1);
        const name = document.createElement("span");
        name.className = "chat-element";
        name.textContent = element;
        const remove = document.createElement("button");
        remove.type = "button";
        remove.setAttribute("aria-label", `Remove marker ${index + 1}`);
        remove.textContent = "×";
        remove.addEventListener("click", () => {
          marked = marked.filter((_, other) => other !== index);
          draw();
        });
        item.append(number, name, remove);
        return item;
      }),
    );
    payload.hidden = descriptions.length === 0;
    payloadText.textContent = JSON.stringify(
      descriptions.map((description, index) => ({ markerNumber: index + 1, ...description })),
      null,
      2,
    );
    requests.replaceChildren(
      ...listDemoRequests(marked.length).map((request) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "chat-request";
        button.textContent = request.text;
        button.disabled = isWorking;
        button.addEventListener("click", () => send(request));
        return button;
      }),
    );
    undo.hidden = edits.length === 0;
    undo.disabled = isWorking;
  };
  const draw = (): void => {
    drawMarkers();
    drawPanel();
  };

  const pick = (element: HTMLElement): void => {
    if (isWorking) return;
    marked = marked.includes(element)
      ? marked.filter((other) => other !== element)
      : [...marked, element].slice(-markerLimit);
    setOpen(true);
    draw();
    if (marked.includes(element)) keepClearOfPanel(element, panel);
  };

  const say = (className: string, text: string): void => {
    const message = document.createElement("p");
    message.className = className;
    message.textContent = text;
    transcript.append(message);
    message.scrollIntoView({ block: "nearest" });
  };
  const send = (request: IDemoRequest): void => {
    const elements = marked;
    const [target] = elements;
    const { elementPath } = describeElement(target);
    isWorking = true;
    setSelecting(false);
    say("chat-user", request.text);
    draw();
    window.setTimeout(() => {
      say("chat-tool", `Edit(${elementPath.split(" > ").at(-1)})`);
      const change = request.createChange(elements);
      edits.push({ element: target, previousStyle: target.getAttribute("style") });
      target.classList.add("is-agent-edited");
      Object.entries(change).forEach(([property, value]) => target.style.setProperty(property, value));
    }, editDelay);
    window.setTimeout(() => {
      say("chat-agent", request.reply);
      isWorking = false;
      marked = [];
      draw();
    }, replyDelay);
  };

  for (const button of selectButtons) {
    button.addEventListener("click", () => setSelecting(!isSelecting));
  }
  chatToggle.addEventListener("click", () => setOpen(panel.hidden === true));
  readRequiredElement(panel, "[data-chat-close]", HTMLButtonElement).addEventListener("click", () => {
    setOpen(false);
    setSelecting(false);
    marked = [];
    draw();
    chatToggle.focus();
  });
  undo.addEventListener("click", () => {
    const edit = edits.pop();
    if (edit === undefined) return;
    if (edit.previousStyle === null) edit.element.removeAttribute("style");
    else edit.element.setAttribute("style", edit.previousStyle);
    say("chat-tool", "Edit undone");
    draw();
  });

  document.addEventListener("pointermove", (event) => {
    if ((isSelecting || event.altKey) && isPickable(event.target)) showHover(event.target);
    else hover.hidden = true;
  });
  document.addEventListener("keyup", (event) => {
    if (event.key === "Alt" && !isSelecting) hover.hidden = true;
  });
  // Follows keyboard focus too, so a link or button can be marked with Tab and Enter while selecting.
  document.addEventListener("focusin", ({ target }) => {
    if (isSelecting && isPickable(target)) showHover(target);
  });
  document.addEventListener(
    "click",
    (event) => {
      if (!(isSelecting || event.altKey) || !isPickable(event.target)) return;
      event.preventDefault();
      event.stopPropagation();
      pick(event.target);
    },
    true,
  );
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    if (isSelecting) setSelecting(false);
    else if (!panel.hidden) setOpen(false);
  });
  new IntersectionObserver(
    ([entry]) => {
      isIntroduced = entry.isIntersecting || entry.boundingClientRect.top < 0;
      drawToolbar();
    },
    { rootMargin: "0px 0px -25% 0px" },
  ).observe(introduction);
  // Content above a marked element can change height, as the terminal and the edits do.
  new ResizeObserver(drawMarkers).observe(document.body);
  document.addEventListener("transitionend", ({ target }) => {
    if (target instanceof HTMLElement && target.classList.contains("is-agent-edited")) drawMarkers();
  });
}

// Scrolls an element the panel covers, as it does on a phone, to above the panel.
function keepClearOfPanel(element: HTMLElement, panel: HTMLElement): void {
  const target = element.getBoundingClientRect();
  const cover = panel.getBoundingClientRect();
  if (target.right <= cover.left || target.bottom <= cover.top) return;
  window.scrollBy({ top: Math.min(target.bottom + panelClearance - cover.top, target.top - panelClearance) });
}

function placeBox(box: HTMLElement, element: HTMLElement): void {
  const bounds = element.getBoundingClientRect();
  box.style.left = `${bounds.left + window.scrollX}px`;
  box.style.top = `${bounds.top + window.scrollY}px`;
  box.style.width = `${bounds.width}px`;
  box.style.height = `${bounds.height}px`;
}
