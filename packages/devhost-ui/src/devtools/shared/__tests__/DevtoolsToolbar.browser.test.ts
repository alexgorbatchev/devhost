import "../../../../test-support/setupBrowserTests";
import { waitFor, within } from "@testing-library/react";
import { assert, afterEach, describe, expect, test } from "@alexgorbatchev/bun-browser-test/runtime";
import { page, userEvent } from "@alexgorbatchev/bun-browser-test/browser";

import type { DevtoolsPosition } from "../devtoolsConfig";
import { readRenderedColors } from "../../../../test-support/readRenderedColors";
import { readDevtoolsStoryShadowCanvas } from "../components/stories/helpers";
import { renderResponsiveToolbar, renderResponsiveToolbarWithReadout, settleToolbar } from "./helpers";

afterEach(async () => {
  await settleToolbar(async () => page.viewport(1024, 768));
});

function expectControlsWithinToolbar(toolbar: HTMLElement): void {
  const bounds = toolbar.getBoundingClientRect();
  const root = toolbar.getRootNode();
  assert(root instanceof ShadowRoot);
  for (const control of within(toolbar).getAllByRole("button")) {
    const rectangle = control.getBoundingClientRect();
    expect(rectangle.left).toBeGreaterThanOrEqual(bounds.left);
    expect(rectangle.right).toBeLessThanOrEqual(bounds.right);
    expect(rectangle.top).toBeGreaterThanOrEqual(bounds.top);
    expect(rectangle.bottom).toBeLessThanOrEqual(bounds.bottom);
    expect(
      control.contains(root.elementFromPoint(rectangle.x + rectangle.width / 2, rectangle.y + rectangle.height / 2)),
    ).toBe(true);
  }
  expect(toolbar.scrollWidth).toBeLessThanOrEqual(toolbar.clientWidth);
}

describe("responsive toolbar", () => {
  test.each<DevtoolsPosition>(["bottom-right", "top-right"])(
    "keeps controls reachable while resizing the %s dock",
    async (position) => {
      await settleToolbar(async () => page.viewport(1280, 720));
      const view = await renderResponsiveToolbar({ position });
      const canvas = await readDevtoolsStoryShadowCanvas(view.container);
      const toolbar = canvas.getByRole("toolbar", { name: "devhost" });
      expect(toolbar.getBoundingClientRect().height).toBe(26);

      for (const width of [768, 640, 480, 375, 320, 768, 1280]) {
        await settleToolbar(async () => page.viewport(width, 768));
        await waitFor(() => expectControlsWithinToolbar(toolbar));
        expect(toolbar.getBoundingClientRect().left).toBeGreaterThanOrEqual(0);
        expect(toolbar.getBoundingClientRect().right).toBeLessThanOrEqual(width);
      }
      expect(toolbar.getBoundingClientRect().height).toBe(26);

      await settleToolbar(() => userEvent.click(canvas.getByRole("button", { name: "Worktrees" })));
      await waitFor(() => expect(canvas.getByRole("region", { name: "Worktrees" })).toBeVisible());
      await settleToolbar(() => userEvent.keyboard("{Escape}"));
      await settleToolbar(() => userEvent.click(canvas.getByRole("button", { name: "Collapse devhost toolbar" })));
      expect(toolbar.getBoundingClientRect().height).toBe(26);
      await settleToolbar(() => userEvent.click(canvas.getByRole("button", { name: "Expand devhost toolbar" })));
      await waitFor(() => expectControlsWithinToolbar(toolbar));
      await settleToolbar(() => userEvent.keyboard("{Tab}{Tab}{Enter}"));
      await waitFor(() => expect(canvas.getByRole("region", { name: "Worktrees" })).toBeVisible());
      await settleToolbar(() => userEvent.keyboard("{Escape}"));
    },
  );

  test.each<DevtoolsPosition>(["bottom-right", "top-right"])(
    "keeps the %s mobile badge and scrollable controls onscreen",
    async (position) => {
      await settleToolbar(async () => page.viewport(320, 480));
      const view = await renderResponsiveToolbarWithReadout({ position });
      const canvas = await readDevtoolsStoryShadowCanvas(view.container);
      const dock = canvas.getByTestId("DevtoolsToolbar");
      const toolbar = canvas.getByRole("toolbar", { name: "devhost" });
      const badge = canvas.getByRole("button", { name: "Devhost controls for demo-stack" });
      await waitFor(() => {
        expect(dock.getBoundingClientRect().top).toBeGreaterThanOrEqual(0);
        expect(dock.getBoundingClientRect().bottom).toBeLessThanOrEqual(480);
        expectControlsWithinToolbar(toolbar);
      });
      expect(within(toolbar).getAllByRole("button")).toEqual([badge]);
      expect(canvas.queryByRole("button", { name: "Worktrees" })).toBeNull();
      await settleToolbar(() => userEvent.click(badge));
      const controls = canvas.getByRole("region", { name: "Devhost controls" });
      await waitFor(() => expect(controls).toBeVisible());
      const panelBounds = controls.getBoundingClientRect();
      const badgeBounds = badge.getBoundingClientRect();
      expect(panelBounds.width).toBe(263);
      expect(panelBounds.right).toBe(320);
      expect(Math.max(panelBounds.top - badgeBounds.bottom, badgeBounds.top - panelBounds.bottom)).toBeGreaterThan(0);
      expect(controls.scrollHeight).toBeGreaterThan(controls.clientHeight);
      const branch = canvas.getByRole("button", { name: "Worktrees" });
      expect(within(controls).getAllByRole("button")[0]).toBe(branch);
      expect(branch).toHaveTextContent("feature/mobile");
      await settleToolbar(() => userEvent.click(branch));
      await waitFor(() => expect(canvas.getByRole("region", { name: "Worktrees" })).toBeVisible());
      await settleToolbar(() => userEvent.keyboard("{Escape}"));
      await waitFor(() => expect(controls).toBeVisible());
      await settleToolbar(() => userEvent.keyboard("{Escape}"));
      await waitFor(() => expect(badge).toHaveAttribute("aria-expanded", "false"));
      await settleToolbar(() => userEvent.click(badge));
      await settleToolbar(async () => page.viewport(1024, 768));
      await waitFor(() => expect(canvas.getByRole("button", { name: "Worktrees" })).toBeVisible());
      await settleToolbar(async () => page.viewport(320, 480));
      await waitFor(() => expect(canvas.queryByRole("region", { name: "Devhost controls" })).toBeNull());
    },
  );

  test("keeps the changed-service restart inside the mobile controls", async () => {
    await settleToolbar(async () => page.viewport(320, 768));
    const view = await renderResponsiveToolbar({ position: "bottom-right", hasChangedService: true });
    const canvas = await readDevtoolsStoryShadowCanvas(view.container);
    await settleToolbar(() => userEvent.click(canvas.getByRole("button", { name: /Devhost controls for / })));
    const controls = canvas.getByRole("region", { name: "Devhost controls" });
    const restart = within(controls).getByRole("button", { name: "Restart changed services" });
    expect(restart).toBeEnabled();
    await waitFor(() => expectControlsWithinToolbar(controls));
  });

  test("separates segments within a row and draws no divider at the start of a wrapped row", async () => {
    // Low enough for the runner to show the page unscaled, so one CSS pixel is one pixel of the screenshot.
    await settleToolbar(async () => page.viewport(768, 480));
    const view = await renderResponsiveToolbar({ position: "bottom-right", stackName: "long-project-".repeat(10) });
    const canvas = await readDevtoolsStoryShadowCanvas(view.container);
    const toolbar = canvas.getByRole("toolbar", { name: "devhost" });
    const left = toolbar.getBoundingClientRect().left + toolbar.clientLeft;
    const segments = [
      ...within(toolbar).getAllByTestId("ToolbarPopover--trigger"),
      ...within(toolbar).getAllByRole("group"),
    ].map((segment) => segment.getBoundingClientRect());
    const rowStarts = segments.filter((segment) => segment.left - left < 2);
    const followers = segments.filter((segment) => segment.left - left >= 2);
    expect(rowStarts.length).toBeGreaterThan(0);
    expect(followers.length).toBeGreaterThan(0);

    // Halfway down each segment: the first pixel inside the bar, the segment's own padding beside it, and the pixel
    // before each segment that follows another.
    const [edges, fills, dividers] = await Promise.all([
      readRenderedColors(rowStarts.map(({ top, height }) => ({ x: left, y: top + height / 2 }))),
      readRenderedColors(rowStarts.map(({ top, height }) => ({ x: left + 2, y: top + height / 2 }))),
      readRenderedColors(followers.map((segment) => ({ x: segment.left - 0.5, y: segment.top + segment.height / 2 }))),
    ]);
    expect(edges).toEqual(fills);
    for (const divider of dividers) expect(divider).not.toBe(fills[0]);
  });

  test("fills a usage meter over its whole height", async () => {
    await settleToolbar(async () => page.viewport(768, 480));
    const view = await renderResponsiveToolbar({ position: "bottom-right" });
    const canvas = await readDevtoolsStoryShadowCanvas(view.container);
    const bounds = canvas.getByRole("meter", { name: "Disk usage" }).getBoundingClientRect();
    const x = bounds.left + bounds.width / 5;

    const [top, bottom, track] = await readRenderedColors([
      { x, y: bounds.top + 1 },
      { x, y: bounds.bottom - 1 },
      { x: bounds.right - bounds.width / 5, y: bounds.bottom - 1 },
    ]);
    expect(bottom).toBe(top);
    expect(bottom).not.toBe(track);
  });

  test("fits long stack and branch names on a narrow screen", async () => {
    await settleToolbar(async () => page.viewport(320, 768));
    const view = await renderResponsiveToolbar({
      position: "bottom-right",
      stackName: "a-very-long-project-name-that-exceeds-the-mobile-viewport",
      branchName: "feature/a-very-long-branch-name-that-exceeds-the-mobile-viewport",
    });
    const canvas = await readDevtoolsStoryShadowCanvas(view.container);
    const toolbar = canvas.getByRole("toolbar", { name: "devhost" });
    const badge = within(toolbar).getByRole("button", { name: /^Devhost controls for / });
    await waitFor(() => expectControlsWithinToolbar(toolbar));
    expect(toolbar.getBoundingClientRect().left).toBeGreaterThanOrEqual(0);
    await settleToolbar(() => userEvent.click(badge));
    expect(canvas.getByRole("button", { name: "Worktrees" })).toHaveAttribute(
      "title",
      "Worktrees: feature/a-very-long-branch-name-that-exceeds-the-mobile-viewport",
    );
    await settleToolbar(() => userEvent.click(badge));
    await waitFor(() => expect(badge).toHaveAttribute("aria-expanded", "false"));
    await waitFor(() => expectControlsWithinToolbar(toolbar));
  });
});
