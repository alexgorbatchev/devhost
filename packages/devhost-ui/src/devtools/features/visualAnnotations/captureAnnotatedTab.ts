import { captureTabSnapshot } from "./captureTabSnapshot";
import type { IAnnotationShape, ITabCaptureOptions, ITabSnapshot } from "./types";
import type { ISelectedAnnotationTarget } from "../annotationComposer/annotationComposerModels";
import type { IRectSnapshot } from "../annotationComposer/types";

interface IAnnotatedTabCaptureOptions extends Omit<ITabCaptureOptions, "prepare"> {
  root: HTMLElement;
  annotationRoot?: HTMLElement | null;
  /** Devhost surfaces the annotations touch stay in the snapshot, because devhost UI is what they annotate. */
  shouldKeepAnnotatedSurfaces: boolean;
  selectedTargets?: readonly ISelectedAnnotationTarget[];
  shapes?: readonly IAnnotationShape[];
}

const annotationStrokePadding: number = 3;
const tooltipSelector: string = '[role=tooltip], [data-slot="tooltip-content"]';

export async function captureAnnotatedTab(options: IAnnotatedTabCaptureOptions): Promise<ITabSnapshot> {
  const includedSurfaces: Element[] = [];
  const roots = new Set([options.root, ...(options.annotationRoot ? [options.annotationRoot] : [])]);
  const restore = (): void => {
    for (const root of roots) root.removeAttribute("data-devhost-capturing");
    for (const surface of includedSurfaces) surface.removeAttribute("data-devhost-capture-include");
  };
  try {
    return await captureTabSnapshot({
      ...options,
      restore: async (signal) => {
        restore();
        await waitForPaint(signal);
        await waitForPaint(signal);
      },
      prepare: async (signal) => {
        await waitForTooltipTransitions(roots, signal);
        includedSurfaces.length = 0;
        const bounds = options.shouldKeepAnnotatedSurfaces ? readAnnotationBounds(options) : [];
        const surfaces = new Set(
          Array.from(roots).flatMap((root) =>
            Array.from(
              root.querySelectorAll(
                `[data-devhost-capture-exclude], :popover-open, :modal, [role=dialog], ${tooltipSelector}`,
              ),
            ),
          ),
        );
        for (const surface of surfaces) {
          if (
            surface === options.annotationRoot ||
            surface.matches(tooltipSelector) ||
            surface.closest("[data-devhost-annotation-controls]") !== null ||
            surface.hasAttribute("data-devhost-capture-include")
          )
            continue;
          const rectangle = surface.getBoundingClientRect();
          if (bounds.some((annotation) => intersects(annotation, rectangle))) includedSurfaces.push(surface);
        }
        const hiddenRegions = Array.from(surfaces)
          .filter(
            (surface) =>
              surface.matches(`[data-devhost-capture-exclude], ${tooltipSelector}`) &&
              !includedSurfaces.includes(surface) &&
              !surface.hasAttribute("data-devhost-capture-include") &&
              surface.checkVisibility({ visibilityProperty: true, opacityProperty: true, contentVisibilityAuto: true }),
          )
          .map((surface) => surface.getBoundingClientRect());
        for (const surface of includedSurfaces) surface.setAttribute("data-devhost-capture-include", "");
        for (const root of roots) root.setAttribute("data-devhost-capturing", "");
        await waitForPaint(signal);
        await waitForPaint(signal);
        return hiddenRegions;
      },
    });
  } finally {
    restore();
  }
}

function readAnnotationBounds(options: IAnnotatedTabCaptureOptions): IRectSnapshot[] {
  const elements = (options.selectedTargets ?? []).flatMap((target) => {
    const rectangle = target.candidate.readRect();
    return rectangle === null ? [] : [rectangle];
  });
  const shapes = (options.shapes ?? []).map(
    (shape): IRectSnapshot => ({
      x: Math.min(shape.start.x, shape.end.x) - window.scrollX - annotationStrokePadding,
      y: Math.min(shape.start.y, shape.end.y) - window.scrollY - annotationStrokePadding,
      width: Math.abs(shape.end.x - shape.start.x) + annotationStrokePadding * 2,
      height: Math.abs(shape.end.y - shape.start.y) + annotationStrokePadding * 2,
    }),
  );
  return [...elements, ...shapes];
}

function intersects(annotation: IRectSnapshot, surface: DOMRect): boolean {
  return (
    surface.width > 0 &&
    surface.height > 0 &&
    annotation.x < surface.right &&
    annotation.x + annotation.width > surface.left &&
    annotation.y < surface.bottom &&
    annotation.y + annotation.height > surface.top
  );
}

/**
 * A tooltip closes when its trigger is pressed, so pressing Send leaves the Send Message tooltip fading out while the
 * capture begins. The frame the capture compares against can already show it almost gone, and hiding it then changes
 * too few pixels to prove a fresh frame. Let tooltip transitions end, and the closed tooltip unmount, before reading
 * which surfaces must change.
 */
async function waitForTooltipTransitions(roots: ReadonlySet<HTMLElement>, signal: AbortSignal): Promise<void> {
  while (true) {
    const transitions = Array.from(roots).flatMap((root) =>
      Array.from(root.querySelectorAll(tooltipSelector)).flatMap((tooltip) =>
        tooltip
          .getAnimations()
          .filter(
            (animation) =>
              (animation.playState === "running" || animation.pending) &&
              Number.isFinite(animation.effect?.getComputedTiming().endTime),
          ),
      ),
    );
    if (transitions.length === 0) return;
    await waitForSettled(
      transitions.map((animation) => animation.finished),
      signal,
    );
    // The tooltip unmounts once its exit animation finishes; read the page after that commit.
    await waitForPaint(signal);
  }
}

function waitForSettled(promises: readonly Promise<unknown>[], signal: AbortSignal): Promise<void> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const abort = (): void => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    void Promise.allSettled(promises).then(() => {
      signal.removeEventListener("abort", abort);
      resolve();
    });
  });
}

function waitForPaint(signal: AbortSignal): Promise<void> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const frame = requestAnimationFrame(() => {
      signal.removeEventListener("abort", abort);
      resolve();
    });
    const abort = (): void => {
      cancelAnimationFrame(frame);
      reject(signal.reason);
    };
    signal.addEventListener("abort", abort, { once: true });
  });
}
