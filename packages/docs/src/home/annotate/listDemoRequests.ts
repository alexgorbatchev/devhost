import type { IDemoRequest } from "./types";

const copiedProperties = [
  "background",
  "border",
  "border-radius",
  "color",
  "font-family",
  "font-size",
  "font-weight",
  "letter-spacing",
  "padding",
  "text-transform",
  "transform",
];
const growth = 1.35;

const matchRequest: IDemoRequest = {
  text: "Make #1 match #2",
  reply: "#1 now has the colors, type, border, and padding of #2.",
  createChange: ([, reference]) => {
    const styles = getComputedStyle(reference);
    return Object.fromEntries(copiedProperties.map((property) => [property, styles.getPropertyValue(property)]));
  },
};

const singleRequests: readonly IDemoRequest[] = [
  {
    text: "Make #1 bigger",
    reply: "#1 is 35% larger.",
    createChange: ([element]) => ({
      "font-size": `${Number.parseFloat(getComputedStyle(element).fontSize) * growth}px`,
    }),
  },
  {
    text: "Paint #1 cyan",
    reply: "#1 is cyan with black text.",
    createChange: () => ({ background: "var(--dh-mark-alt)", color: "var(--dh-mark-ink)" }),
  },
  {
    text: "Tilt #1 a little",
    reply: "#1 leans three degrees. Tell the designer it was intentional.",
    createChange: () => ({ display: "inline-block", transform: "rotate(-3deg)" }),
  },
];

// The requests the scripted agent can carry out for this many marked elements.
export function listDemoRequests(markerCount: number): readonly IDemoRequest[] {
  if (markerCount === 0) return [];
  return markerCount === 1 ? singleRequests : [matchRequest, ...singleRequests];
}
