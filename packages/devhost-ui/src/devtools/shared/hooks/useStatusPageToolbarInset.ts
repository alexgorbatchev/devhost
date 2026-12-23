import { useLayoutEffect } from "react";

import { STATUS_PAGE_ATTRIBUTE_NAME, TOOLBAR_INSET_PROPERTY_NAMES } from "../constants";
import type { DevtoolsPosition } from "../devtoolsConfig";

/**
 * Tells a built-in status page how much of its viewport edge the toolbar covers, so that the page keeps its content
 * scrollable clear of the toolbar. This writes to the document on devhost's own pages only: an application's document
 * is never changed.
 */
export function useStatusPageToolbarInset(position: DevtoolsPosition, inset: number | null): void {
  useLayoutEffect(() => {
    const { body } = document;
    if (inset === null || !body.hasAttribute(STATUS_PAGE_ATTRIBUTE_NAME)) return;
    const propertyName = TOOLBAR_INSET_PROPERTY_NAMES[position];
    body.style.setProperty(propertyName, `${inset}px`);
    return () => {
      body.style.removeProperty(propertyName);
    };
  }, [inset, position]);
}
