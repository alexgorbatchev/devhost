import type { IElementDescription } from "./types";

const describedProperties = ["color", "background-color", "font-size", "font-weight", "padding", "border-radius"];
const uninformativeValues: ReadonlySet<string> = new Set(["", "0px", "normal", "none", "rgba(0, 0, 0, 0)"]);
const pathDepth = 4;
const nameLength = 32;

// The part of devhost's page context that a page without source maps can give: which element, where it is, and
// how it looks. The field names are the ones devhost sends.
export function describeElement(element: HTMLElement): IElementDescription {
  const bounds = element.getBoundingClientRect();
  const styles = getComputedStyle(element);
  const text = readText(element);
  return {
    element: `${element.localName}${text === "" ? "" : ` "${truncate(text, nameLength)}"`}`,
    elementPath: readPath(element),
    boundingBox: {
      x: Math.round(bounds.left + window.scrollX),
      y: Math.round(bounds.top + window.scrollY),
      width: Math.round(bounds.width),
      height: Math.round(bounds.height),
    },
    computedStyles: Object.fromEntries(
      describedProperties
        .map((property) => [property, styles.getPropertyValue(property)])
        .filter(([, value]) => !uninformativeValues.has(value)),
    ),
    nearbyText: truncate(text, 80),
  };
}

function readPath(element: HTMLElement): string {
  const parts: string[] = [];
  let current: HTMLElement | null = element;
  while (current !== null && current !== document.body && parts.length < pathDepth) {
    const [className] = current.classList;
    parts.unshift(current.id !== "" ? `#${current.id}` : className === undefined ? current.localName : `.${className}`);
    current = current.parentElement;
  }
  return parts.join(" > ");
}

function readText(element: HTMLElement): string {
  return (element.textContent ?? "").replace(/\s+/g, " ").trim();
}

function truncate(text: string, length: number): string {
  return text.length > length ? `${text.slice(0, length).trimEnd()}…` : text;
}
