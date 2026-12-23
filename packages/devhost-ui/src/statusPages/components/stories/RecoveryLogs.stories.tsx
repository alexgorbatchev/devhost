import type { Meta, StoryObj } from "@storybook/react";
import { expect, userEvent, waitFor, within } from "storybook/test";
import { RecoveryLogs } from "../RecoveryLogs";
import { GrowingLogs, readDistanceFromEnd, readScrollViewport } from "./helpers";
import "../../statusPages.css";

const meta: Meta<typeof RecoveryLogs> = {
  title: "@alexgorbatchev/devhost-ui/statusPages/components/RecoveryLogs",
  component: RecoveryLogs,
  args: { lines: Array.from({ length: 40 }, (_, index) => `[web] line ${index + 1}`) },
};
export default meta;
type Story = StoryObj<typeof meta>;

/** New lines stay in view at the end; a reader who scrolled back keeps their place until they return. */
const Default: Story = {
  render: ({ lines }) => <GrowingLogs lines={lines} />,
  play: async ({ canvasElement }): Promise<void> => {
    const viewport = readScrollViewport(canvasElement);
    const add = within(canvasElement).getByRole("button", { name: "Add line" });
    const expectNewLineAtTheEnd = async (): Promise<void> => {
      const height = viewport.scrollHeight;
      await userEvent.click(add);
      await waitFor(() => {
        expect(viewport.scrollHeight).toBeGreaterThan(height);
        expect(readDistanceFromEnd(viewport)).toBeLessThanOrEqual(1);
      });
    };
    const scrollTo = async (top: number): Promise<void> => {
      const scrolled = new Promise((resolve) => viewport.addEventListener("scroll", resolve, { once: true }));
      viewport.scrollTop = top;
      await scrolled;
    };
    await expectNewLineAtTheEnd();
    await scrollTo(100);
    const height = viewport.scrollHeight;
    await userEvent.click(add);
    await waitFor(() => expect(viewport.scrollHeight).toBeGreaterThan(height));
    await new Promise(requestAnimationFrame);
    expect(viewport.scrollTop).toBe(100);
    await scrollTo(viewport.scrollHeight);
    await expectNewLineAtTheEnd();
  },
};

export { Default as RecoveryLogs };
