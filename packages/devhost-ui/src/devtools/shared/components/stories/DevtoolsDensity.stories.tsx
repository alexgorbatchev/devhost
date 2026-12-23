import { Button as LibraryButton } from "@alexgorbatchev/shadcn";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useRef, type JSX } from "react";
import { expect, waitFor } from "storybook/test";

import { Button } from "../../index";
import { AnnotationTopLayer } from "../AnnotationTopLayer";
import { DevtoolsDensity } from "../DevtoolsDensity";
import { DevtoolsTopLayer } from "../DevtoolsTopLayer";
import { readDevtoolsStoryShadowCanvas, renderDevtoolsInStoryShadowRoot } from "./helpers";

function LayersScene(): JSX.Element {
  const annotationReference = useRef<HTMLDivElement | null>(null);
  return (
    <DevtoolsTopLayer>
      <div className="pointer-events-auto flex gap-2 p-4">
        <Button>Devtools control</Button>
        <LibraryButton>Library control</LibraryButton>
      </div>
      <AnnotationTopLayer isVisible ref={annotationReference}>
        <div className="pointer-events-auto absolute top-24 left-4 flex gap-2">
          <Button>Annotation control</Button>
          <LibraryButton>Annotation library control</LibraryButton>
        </div>
      </AnnotationTopLayer>
    </DevtoolsTopLayer>
  );
}

const meta: Meta<typeof DevtoolsDensity> = {
  component: DevtoolsDensity,
  title: "@alexgorbatchev/devhost-ui/devtools/shared/components/DevtoolsDensity",
  render: () => renderDevtoolsInStoryShadowRoot(<LayersScene />),
};
export default meta;
type Story = StoryObj<typeof DevtoolsDensity>;

async function expectControlHeights(canvasElement: HTMLElement, height: number): Promise<void> {
  const canvas = await readDevtoolsStoryShadowCanvas(canvasElement);
  for (const name of ["Devtools control", "Library control", "Annotation control", "Annotation library control"]) {
    const control = await canvas.findByRole("button", { name });
    await waitFor(() => expect(control.getBoundingClientRect().height).toBe(height));
  }
}

export const Compact: Story = {
  play: ({ canvasElement }) => expectControlHeights(canvasElement, 20),
};

/** On a phone every control takes the library's touch height, in each devtools top layer. */
export const TouchOnPhone: Story = {
  globals: { viewport: { value: "devtoolsPhone", isRotated: false } },
  parameters: {
    viewport: {
      options: {
        devtoolsPhone: { name: "Phone (390 × 844)", styles: { width: "390px", height: "844px" }, type: "mobile" },
      },
    },
  },
  play: ({ canvasElement }) => expectControlHeights(canvasElement, 38),
};
