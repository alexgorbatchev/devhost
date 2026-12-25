import type { Meta, StoryObj } from "@storybook/react";
import { expect, userEvent, waitFor, within } from "storybook/test";
import { ChatSettings } from "../ChatSettings";
import {
  PageChatScene,
  ShadowPageChatScene,
  chooseChatSetting,
  installPageChatCatalog,
  installUnavailableHarnessCatalog,
} from "./helpers";
import { readDevtoolsStoryShadowCanvas } from "../../../../shared/components/stories/helpers";
import { nativeStoryInput as nativeUserEvent } from "../../../../../../test-support/nativeStoryInput";
const meta: Meta<typeof ChatSettings> = {
  component: ChatSettings,
  title: "@alexgorbatchev/devhost-ui/devtools/features/agentChat/components/ChatSettings",
  render: () => <PageChatScene />,
  beforeEach: installPageChatCatalog,
};
export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Open chat" }));
    expect(canvas.queryByRole("combobox", { name: "Harness" })).toBeNull();
    await userEvent.click(canvas.getByRole("button", { name: "Chat Settings" }));
    const dialog = await canvas.findByRole("dialog", { name: "Chat Settings" });
    await waitFor(() => expect(dialog).toBeVisible());
    const model = within(dialog).getByRole("combobox", { name: "Model" });
    await waitFor(() => expect(model).toHaveTextContent("Configured default"));
    // Each model shows its native catalog description under its name, without making it part of the name.
    await userEvent.click(model);
    const discovered = await canvas.findByRole("option", { name: "Discovered Codex model" });
    expect(discovered).toHaveAccessibleDescription("From installed harness");
    await waitFor(() => expect(within(discovered).getByText("From installed harness")).toBeVisible());
    expect(canvas.getByRole("option", { name: "Configured default" })).not.toHaveAccessibleDescription();
    await userEvent.click(discovered);
    await waitFor(() => expect(canvas.queryByRole("listbox")).toBeNull());
    expect(model).toHaveTextContent("Discovered Codex model");
    expect(model).not.toHaveTextContent("From installed harness");
    expect(model.getBoundingClientRect().height).toBeGreaterThanOrEqual(28);
    // The trigger spans the dialog's field column instead of shrinking to its label.
    expect(model.getBoundingClientRect().width).toBe(
      within(dialog).getByRole("combobox", { name: "Harness" }).getBoundingClientRect().width,
    );
    // The first field stands as far from the description as the next field from the first.
    const harness = within(dialog).getByRole("combobox", { name: "Harness" }).getBoundingClientRect();
    const description = within(dialog).getByText("Choose your harness, model, and conversation.");
    const harnessGap =
      within(dialog).getByText("Harness").getBoundingClientRect().top - description.getBoundingClientRect().bottom;
    const modelGap = within(dialog).getByText("Model").getBoundingClientRect().top - harness.bottom;
    expect(modelGap).toBeGreaterThan(0);
    expect(harnessGap).toBeCloseTo(modelGap, 0);
    await chooseChatSetting(canvas, "Model", "Configured default");
    expect(model).toHaveTextContent("Configured default");
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(canvas.getByRole("button", { name: "Chat Settings" })).toHaveFocus());
  },
};
export const InjectedSettingsReceivePointerInput: Story = {
  render: () => <ShadowPageChatScene />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const counter = canvas.getByRole("button", { name: "Page counter: 0" });
    const shadowCanvas = await readDevtoolsStoryShadowCanvas(canvasElement);
    await nativeUserEvent.click(shadowCanvas.getByRole("button", { name: "Chat Settings" }));
    const dialog = await shadowCanvas.findByRole("dialog", { name: "Chat Settings" });
    const model = within(dialog).getByRole("combobox", { name: "Model" });
    const root = model.getRootNode();
    expect(root).toBeInstanceOf(ShadowRoot);
    const rectangle = model.getBoundingClientRect();
    await waitFor(() =>
      expect(
        model.contains(
          (root as ShadowRoot).elementFromPoint(
            rectangle.left + rectangle.width / 2,
            rectangle.top + rectangle.height / 2,
          ),
        ),
      ).toBe(true),
    );
    // The backdrop dims the page's annotation tools with everything else outside the dialog.
    const tools = shadowCanvas.getByLabelText("Page Annotation Tools").getBoundingClientRect();
    expect(
      (root as ShadowRoot).elementFromPoint(tools.left + tools.width / 2, tools.top + tools.height / 2),
    ).toHaveAttribute("data-slot", "dialog-overlay");
    await waitFor(() => expect(model).toBeEnabled());
    await nativeUserEvent.click(model);
    // The list renders in the devtools shadow root, where the page's pointer input reaches it.
    const option = await shadowCanvas.findByRole("option", { name: "Discovered Codex model" });
    expect(option.getRootNode()).toBe(root);
    // The list opens below its field at the field's width, so it covers neither the field nor its label.
    await waitFor(() => {
      const field = model.getBoundingClientRect();
      const list = shadowCanvas.getByRole("listbox").closest('[data-slot="select-content"]')?.getBoundingClientRect();
      expect(list?.left).toBeCloseTo(field.left, 0);
      expect(list?.width).toBeCloseTo(field.width, 0);
      expect(list?.top).toBeGreaterThanOrEqual(field.bottom);
    });
    await nativeUserEvent.click(option);
    await waitFor(() => expect(model).toHaveTextContent("Discovered Codex model"));
    expect(counter).toHaveTextContent("Page counter: 0");
    await nativeUserEvent.click(within(dialog).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(shadowCanvas.queryByRole("dialog", { name: "Chat Settings" })).toBeNull());
    await nativeUserEvent.click(shadowCanvas.getByRole("button", { name: "Chat Settings" }));
    await shadowCanvas.findByRole("dialog", { name: "Chat Settings" });
    const backdrop = (root as ShadowRoot).elementFromPoint(4, 4);
    expect(backdrop).toHaveAttribute("data-slot", "dialog-overlay");
    await nativeUserEvent.click(backdrop as HTMLElement, { position: { x: 4, y: 4 } });
    await waitFor(() => expect(shadowCanvas.queryByRole("dialog", { name: "Chat Settings" })).toBeNull());
    expect(counter).toHaveTextContent("Page counter: 0");
    await nativeUserEvent.click(counter);
    expect(canvas.getByRole("button", { name: "Page counter: 1" })).toBeVisible();
  },
};

export const UnavailableHarnessIsOfferedDisabled: Story = {
  beforeEach: installUnavailableHarnessCatalog,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Open chat" }));
    await userEvent.click(canvas.getByRole("button", { name: "Chat Settings" }));
    const harness = await canvas.findByRole("combobox", { name: "Harness" });
    await waitFor(() => expect(harness).toHaveTextContent("Codex"));
    await userEvent.click(harness);
    const listbox = await canvas.findByRole("listbox");
    expect(within(listbox).getByRole("option", { name: "Codex" })).not.toHaveAttribute("aria-disabled", "true");
    expect(within(listbox).getByRole("option", { name: "Claude Code (unavailable)" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(canvas.queryByRole("listbox")).toBeNull());
    expect(harness).toHaveTextContent("Codex");
  },
};
