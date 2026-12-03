import type { IStoryInputOptions, IStoryInputRequest, IStoryPoint } from "./nativeStoryInputTypes";

declare global {
  interface Window {
    devhostStoryInput(request: IStoryInputRequest): Promise<void>;
  }
}

async function sendInput(request: IStoryInputRequest, target?: Element, source?: Element): Promise<void> {
  const attribute = "data-devhost-story-input";
  const elements = [...new Set([target, source].filter((element): element is Element => Boolean(element)))];
  const previousValues = elements.map((element) => element.getAttribute(attribute));
  const selectors = new Map<Element, string>();
  try {
    for (const element of elements) {
      const id = crypto.randomUUID();
      element.setAttribute(attribute, id);
      selectors.set(element, `[${attribute}="${id}"]`);
    }
    await window.devhostStoryInput({
      ...request,
      target: target && selectors.get(target),
      source: source && selectors.get(source),
    });
  } finally {
    for (const [index, element] of elements.entries()) {
      const previousValue = previousValues[index];
      if (previousValue === null || previousValue === undefined) element.removeAttribute(attribute);
      else element.setAttribute(attribute, previousValue);
    }
  }
}

/** Trusted browser input supplied by the Storybook runner's Playwright page. */
export const nativeStoryInput = {
  click(target: Element, options?: IStoryInputOptions): Promise<void> {
    return sendInput({ action: "click", options }, target);
  },
  drag(source: Element, target: Element, options?: IStoryInputOptions): Promise<void> {
    return sendInput({ action: "drag", options }, target, source);
  },
  wheel(target: Element, options: IStoryInputOptions): Promise<void> {
    return sendInput({ action: "wheel", options }, target);
  },
  fill(target: Element, text: string): Promise<void> {
    return sendInput({ action: "fill", text }, target);
  },
  press(text: string): Promise<void> {
    return window.devhostStoryInput({ action: "press", text });
  },
  type(text: string): Promise<void> {
    return window.devhostStoryInput({ action: "type", text });
  },
  prepareClipboard(): Promise<void> {
    return window.devhostStoryInput({ action: "clipboard" });
  },
  mouse(phase: IStoryInputRequest["phase"], point: IStoryPoint): Promise<void> {
    return window.devhostStoryInput({ action: "mouse", phase, point });
  },
};
