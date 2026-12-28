import { commands } from "@alexgorbatchev/bun-browser-test/browser";

let wheelTargetSequence: number = 0;

interface IWheelDelta {
  x?: number;
  y?: number;
}

/** Dispatches a real Playwright mouse wheel event over the center of `element`. */
export async function wheelElement(element: Element, delta: IWheelDelta): Promise<void> {
  const existingTarget: string | null = element.getAttribute("data-devhost-wheel-target");
  const targetId: string = existingTarget ?? `wheel-${++wheelTargetSequence}`;
  if (existingTarget === null) {
    element.setAttribute("data-devhost-wheel-target", targetId);
  }

  try {
    await commands.wheel(`[data-devhost-wheel-target="${targetId}"]`, delta.x ?? 0, delta.y ?? 0);
  } finally {
    if (existingTarget === null) {
      element.removeAttribute("data-devhost-wheel-target");
    }
  }
}
