import type { Meta, StoryObj } from "@storybook/react";
import { expect, within } from "storybook/test";
import { PathText } from "../PathText";
import "../../statusPages.css";

const PATH = "/home/user/.config/devhost/config.toml";

const meta: Meta<typeof PathText> = {
  title: "@alexgorbatchev/devhost-ui/statusPages/components/PathText",
  component: PathText,
  args: { path: PATH },
};
export default meta;
type Story = StoryObj<typeof meta>;

/** Narrows the story to a number of characters and reads how many each rendered line holds. */
async function readLineLengths(canvasElement: HTMLElement, characters: number): Promise<number[]> {
  await document.fonts.ready;
  const text = within(canvasElement).getByText(PATH);
  const character = text.getBoundingClientRect().width / PATH.length;
  canvasElement.style.width = `${characters * character}px`;
  const range = document.createRange();
  range.selectNodeContents(text);
  const lines = new Map<number, number>();
  for (const { top, width } of range.getClientRects()) lines.set(top, (lines.get(top) ?? 0) + width);
  return [...lines.values()].map((width) => Math.round(width / character));
}

/** One character short of the path's length, the whole file name moves to the second line, not its last letter. */
export const WrapsBetweenFolders: Story = {
  play: async ({ canvasElement }): Promise<void> => {
    expect(await readLineLengths(canvasElement, PATH.length - 0.5)).toEqual([27, "config.toml".length]);
  },
};

export const BreaksANameThatCannotFit: Story = {
  args: { isSecondary: true },
  play: async ({ canvasElement }): Promise<void> => {
    expect(Math.max(...(await readLineLengths(canvasElement, 8.5)))).toBe(8);
  },
};
