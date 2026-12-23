import type { Meta, StoryObj } from "@storybook/react";
import { expect, waitFor, within } from "storybook/test";
import { RecoveryLogs } from "../RecoveryLogs";
import { countCutLines, readDistanceFromEnd, readScrollViewport } from "./helpers";
import { LogScrollArea } from "../LogScrollArea";
import "../../statusPages.css";

const meta: Meta<typeof LogScrollArea> = {
  title: "@alexgorbatchev/devhost-ui/statusPages/components/LogScrollArea",
  component: LogScrollArea,
};
export default meta;
type Story = StoryObj<typeof meta>;

/** After a failure the newest lines come first to the reader, whole, beside a scrollbar that shows there are more. */
export const LongLogs: Story = {
  args: { children: <RecoveryLogs lines={Array.from({ length: 40 }, (_, index) => `[web] line ${index + 1}`)} /> },
  play: async ({ canvasElement }): Promise<void> => {
    const viewport = readScrollViewport(canvasElement);
    await waitFor(() => expect(readDistanceFromEnd(viewport)).toBeLessThanOrEqual(1));
    expect(viewport.scrollTop).toBeGreaterThan(0);
    expect(countCutLines(viewport)).toBe(0);
    await waitFor(() => expect(canvasElement.querySelector('[data-slot="scroll-area-thumb"]')).toBeVisible());
    viewport.scrollTop = 0;
    expect(countCutLines(viewport)).toBe(0);
  },
};

export const ShortLogsTakeTheirOwnHeight: Story = {
  args: { children: <RecoveryLogs lines={["[web] line 1", "[web] line 2"]} /> },
  play: async ({ canvasElement }): Promise<void> => {
    const viewport = readScrollViewport(canvasElement);
    const lines = within(canvasElement).getByText(/line 1/);
    expect(viewport.getBoundingClientRect().height).toBeCloseTo(lines.getBoundingClientRect().height, 0);
    expect(canvasElement.querySelector('[data-slot="scroll-area-thumb"]')).toBeNull();
  },
};
