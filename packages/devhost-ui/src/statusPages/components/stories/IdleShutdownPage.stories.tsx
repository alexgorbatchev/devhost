import type { Meta, StoryObj } from "@storybook/react";
import { expect, fn, waitFor, within } from "storybook/test";
import type { IRecoveryClient } from "../../types";
import { IdleShutdownPage } from "../IdleShutdownPage";
import { createStoryClient } from "./helpers";

const lastActivity = Date.parse("2026-03-12T09:02:00Z");
const stoppedAt = Date.parse("2026-03-12T10:02:00Z");
const idleClient = {
  ...createStoryClient(),
  restart: fn<IRecoveryClient["restart"]>(),
};

const meta: Meta<typeof IdleShutdownPage> = {
  title: "@alexgorbatchev/devhost-ui/statusPages/components/IdleShutdownPage",
  component: IdleShutdownPage,
  args: {
    client: idleClient,
    title: "Stack timed out",
    status: 503,
    idle: { stack: "fernhill", lastActivity, stoppedAt, timeoutMillis: 3_600_000 },
  },
};
export default meta;
type Story = StoryObj<typeof meta>;

const Default: Story = {
  play: async ({ canvasElement, userEvent }): Promise<void> => {
    const canvas = within(canvasElement);
    const button = (): HTMLElement => canvas.getByRole("button", { name: "Restart stack" });
    idleClient.restart.mockRejectedValueOnce(new Error("The web service did not start."));
    idleClient.restart.mockResolvedValueOnce(undefined);
    await expect(canvas.getByRole("heading", { level: 1 })).toHaveTextContent("Stack timed out");
    await expect(canvas.getByText("Devhost stopped fernhill after its idle timeout of 1 hour.")).toBeVisible();
    await expect(canvasElement.querySelector('time[datetime="2026-03-12T09:02:00.000Z"]')).toBeVisible();
    await expect(canvasElement.querySelector('time[datetime="2026-03-12T10:02:00.000Z"]')).toBeVisible();
    await userEvent.click(button());
    await expect(await canvas.findByRole("alert")).toHaveTextContent("The web service did not start.");
    await expect(idleClient.reload).not.toHaveBeenCalled();
    await userEvent.click(button());
    await waitFor(() => expect(idleClient.reload).toHaveBeenCalledTimes(1));
    await expect(idleClient.restart).toHaveBeenLastCalledWith(expect.any(AbortSignal), stoppedAt);
  },
};
export { Default as IdleShutdownPage };
