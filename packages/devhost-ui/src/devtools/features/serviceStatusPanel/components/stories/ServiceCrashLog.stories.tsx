import type { Meta, StoryObj } from "@storybook/react";
import { expect, waitFor, within } from "storybook/test";

import {
  readDevtoolsStoryShadowCanvas,
  renderInDevtoolsStoryShadowRoot,
  StorybookThemeProvider,
} from "../../../../shared/components/stories/helpers";
import { ServiceCrashLog } from "../ServiceCrashLog";

const meta: Meta<typeof ServiceCrashLog> = {
  title: "@alexgorbatchev/devhost-ui/devtools/features/serviceStatusPanel/components/ServiceCrashLog",
  component: ServiceCrashLog,
  args: {
    serviceName: "api",
    entries: Array.from({ length: 80 }, (_, index) => ({
      id: index,
      serviceName: "api",
      stream: "stdout",
      line: `line ${index + 1}`,
    })),
  },
  render: (args, context) =>
    renderInDevtoolsStoryShadowRoot(
      <StorybookThemeProvider globals={context.globals}>
        <div className="flex h-60 flex-col">
          <ServiceCrashLog {...args} />
        </div>
      </StorybookThemeProvider>,
    ),
};

export default meta;
type Story = StoryObj<typeof meta>;

/** The lines that explain the exit are the last ones, so a long log opens at its end. */
const Default: Story = {
  play: async ({ canvasElement }): Promise<void> => {
    const canvas = await readDevtoolsStoryShadowCanvas(canvasElement);
    const logs = await canvas.findByRole("region", { name: "api logs" });
    const newest = canvas.getByText("line 80");
    await waitFor(() => {
      expect(logs.scrollTop).toBeGreaterThan(0);
      expect(newest.getBoundingClientRect().bottom).toBeLessThanOrEqual(logs.getBoundingClientRect().bottom + 1);
    });
    const { top, bottom } = logs.getBoundingClientRect();
    const cutLines = within(logs)
      .getAllByText(/^line \d+$/)
      .map((line) => line.getBoundingClientRect())
      .filter((line) => [top, bottom].some((edge) => line.top < edge - 1 && line.bottom > edge + 1));
    expect(cutLines).toEqual([]);
  },
};

export { Default as ServiceCrashLog };
