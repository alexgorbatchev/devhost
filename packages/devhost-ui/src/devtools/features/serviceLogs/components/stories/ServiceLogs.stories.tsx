import type { Meta, StoryObj } from "@storybook/react";
import { useRef, useState, type JSX } from "react";
import { expect, userEvent, waitFor, within } from "storybook/test";

import {
  readDevtoolsStoryShadowCanvas,
  renderInDevtoolsStoryShadowRoot,
  StorybookThemeProvider,
} from "@/devtools/shared/components/stories/helpers";
import { ServiceLogs as ServiceLogsOverlay } from "../ServiceLogs";

function EmptyServiceLogs(): JSX.Element {
  const portal = useRef<HTMLDivElement | null>(null);
  const [isOpen, setIsOpen] = useState(false);

  return (
    <>
      <ServiceLogsOverlay entries={[]} isOpen={isOpen} onOpenChange={setIsOpen} portalContainer={portal} />
      <div ref={portal} />
    </>
  );
}

const meta: Meta<typeof EmptyServiceLogs> = {
  title: "@alexgorbatchev/devhost-ui/devtools/features/serviceLogs/components/ServiceLogs",
  component: EmptyServiceLogs,
  render: (_args, context) =>
    renderInDevtoolsStoryShadowRoot(
      <StorybookThemeProvider globals={context.globals}>
        <EmptyServiceLogs />
      </StorybookThemeProvider>,
    ),
};

export default meta;

type Story = StoryObj<typeof meta>;

/** The button works before any service has produced output. */
const Default: Story = {
  play: async ({ canvasElement }): Promise<void> => {
    const canvas = await readDevtoolsStoryShadowCanvas(canvasElement);
    const button = await canvas.findByRole("button", { name: "Logs" });
    button.focus();
    await userEvent.keyboard("{Enter}");
    const dialog = await canvas.findByRole("dialog", { name: "Service logs" });
    await waitFor(() => expect(within(dialog).getByText("No logs yet.")).toBeVisible());
    await userEvent.click(within(dialog).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(dialog).not.toBeVisible());
  },
};

export { Default as ServiceLogs };
