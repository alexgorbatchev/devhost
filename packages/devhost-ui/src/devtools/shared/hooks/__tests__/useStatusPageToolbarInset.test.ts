import "../../../../../test-support/setupBrowserTests";
import { renderHook } from "@testing-library/react";
import { afterEach, describe, expect, test } from "@alexgorbatchev/bun-browser-test/runtime";

import { STATUS_PAGE_ATTRIBUTE_NAME, TOOLBAR_INSET_PROPERTY_NAMES } from "../../constants";
import type { DevtoolsPosition } from "../../devtoolsConfig";
import { useStatusPageToolbarInset } from "../useStatusPageToolbarInset";

interface IToolbarInsetProps {
  inset: number | null;
  position: DevtoolsPosition;
}

function renderToolbarInset(initialProps: IToolbarInsetProps) {
  return renderHook(({ inset, position }: IToolbarInsetProps) => useStatusPageToolbarInset(position, inset), {
    initialProps,
  });
}

function readInset(position: DevtoolsPosition): string {
  return document.body.style.getPropertyValue(TOOLBAR_INSET_PROPERTY_NAMES[position]);
}

describe("useStatusPageToolbarInset", () => {
  afterEach(() => {
    document.body.removeAttribute(STATUS_PAGE_ATTRIBUTE_NAME);
  });

  test("leaves an application's document unchanged", () => {
    const styleBefore = document.body.getAttribute("style");

    renderToolbarInset({ inset: 82, position: "bottom-right" });

    expect(document.body.getAttribute("style")).toBe(styleBefore);
  });

  test("follows the toolbar's height and edge on a status page, and clears both when it unmounts", () => {
    document.body.setAttribute(STATUS_PAGE_ATTRIBUTE_NAME, "recovery");
    const hook = renderToolbarInset({ inset: null, position: "bottom-right" });
    expect(readInset("bottom-right")).toBe("");

    hook.rerender({ inset: 82, position: "bottom-right" });
    expect(readInset("bottom-right")).toBe("82px");

    hook.rerender({ inset: 34, position: "top-right" });
    expect(readInset("bottom-right")).toBe("");
    expect(readInset("top-right")).toBe("34px");

    hook.unmount();
    expect(readInset("top-right")).toBe("");
  });
});
