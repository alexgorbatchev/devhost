import type { Meta, StoryObj } from "@storybook/react";
import { expect, fireEvent, waitFor } from "storybook/test";

import {
  readDevtoolsStoryShadowCanvas,
  renderInDevtoolsStoryShadowRoot,
  StorybookThemeProvider,
} from "@/devtools/shared/components/stories/helpers";
import { AnnotationSelectionHint } from "../AnnotationSelectionHint";

const meta: Meta<typeof AnnotationSelectionHint> = {
  title: "@alexgorbatchev/devhost-ui/devtools/features/annotationComposer/components/AnnotationSelectionHint",
  component: AnnotationSelectionHint,
  render: (args, context) =>
    renderInDevtoolsStoryShadowRoot(
      <StorybookThemeProvider globals={context.globals}>
        <AnnotationSelectionHint {...args} />
      </StorybookThemeProvider>,
    ),
};

export default meta;

type Story = StoryObj<typeof meta>;

export const Visible: Story = {
  args: {
    isVisible: true,
  },
  play: async ({ canvasElement }): Promise<void> => {
    const shadowCanvas = await readDevtoolsStoryShadowCanvas(canvasElement);
    const hint = await shadowCanvas.findByRole("status", { name: "Annotation selection" });

    await waitFor(() => expect(hint).toBeVisible());
    await expect(hint).toHaveTextContent("Annotateclick to mark elements");
  },
};

/** Near the right edge, the hint stops short of it at its full width. */
export const StaysClearOfTheRightEdge: Story = {
  args: {
    isVisible: true,
    text: "Drag to draw an arrow. Esc to cancel.",
  },
  globals: { viewport: { value: "hintMobile", isRotated: false } },
  parameters: {
    viewport: {
      options: {
        hintMobile: { name: "Mobile hint (390 × 844)", styles: { width: "390px", height: "844px" }, type: "mobile" },
      },
    },
  },
  play: async ({ canvasElement }): Promise<void> => {
    const shadowCanvas = await readDevtoolsStoryShadowCanvas(canvasElement);
    const hint = await shadowCanvas.findByRole("status", { name: "Annotation selection" });
    await waitFor(() => expect(hint).toBeVisible());

    await fireEvent.pointerMove(document.body, { clientX: 300, clientY: 200 });
    await waitFor(() => expect(hint.getBoundingClientRect().top).toBe(220));
    await expect(window.innerWidth - hint.getBoundingClientRect().right).toBeCloseTo(8, 0);
    await expect(hint.getBoundingClientRect().left).toBeGreaterThanOrEqual(8);
  },
};

export const Hidden: Story = {
  args: {
    isVisible: false,
  },
  play: async ({ canvasElement }): Promise<void> => {
    const shadowCanvas = await readDevtoolsStoryShadowCanvas(canvasElement);

    await expect(shadowCanvas.queryByRole("status", { name: "Annotation selection" })).toBeNull();
  },
};
