import type { Meta, StoryObj } from "@storybook/react";
import { expect, within } from "storybook/test";
import { PathText } from "../PathText";
import "../../statusPages.css";

const PATH = "/home/user/.config/devhost/config.toml";
const URL_WITH_PORT = "https://shopdocs.localhost:28443";

const meta: Meta<typeof PathText> = {
  title: "@alexgorbatchev/devhost-ui/statusPages/components/PathText",
  component: PathText,
  args: { path: PATH },
};
export default meta;
type Story = StoryObj<typeof meta>;

/** Narrows the story to a number of characters and reads how many each rendered line holds. */
async function readLineLengths(canvasElement: HTMLElement, path: string, characters: number): Promise<number[]> {
  await document.fonts.ready;
  // An earlier story on the same page may have left the canvas narrow.
  canvasElement.style.width = "";
  const text = within(canvasElement).getByText(path);
  const character = text.getBoundingClientRect().width / path.length;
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
    expect(await readLineLengths(canvasElement, PATH, PATH.length - 0.5)).toEqual([27, "config.toml".length]);
  },
};

export const BreaksANameThatCannotFit: Story = {
  args: { isSecondary: true },
  play: async ({ canvasElement }): Promise<void> => {
    expect(Math.max(...(await readLineLengths(canvasElement, PATH, 8.5)))).toBe(8);
  },
};

/** The port moves to the second line whole, and the scheme keeps its slashes. */
export const WrapsUrlBeforeItsPort: Story = {
  args: { path: URL_WITH_PORT, kind: "url" },
  play: async ({ canvasElement }): Promise<void> => {
    const lengths = await readLineLengths(canvasElement, URL_WITH_PORT, URL_WITH_PORT.length - 0.5);
    expect(lengths).toEqual(["https://shopdocs.localhost".length, ":28443".length]);
  },
};
