import type { Meta, StoryObj } from "@storybook/react";
import { expect, userEvent, waitFor, within } from "storybook/test";
import { nativeStoryInput as nativeUserEvent } from "../../../../../../test-support/nativeStoryInput";
import { z } from "zod";
import { CompactChat } from "../CompactChat";
import { readContrastRatio } from "../../../../../../../../test-support/readContrastRatio";
import {
  ChatReloadScene,
  openSavedChatConversation,
  installChatReloadServer,
  readSentChatCommands,
  acknowledgeChatSend,
  deliverChatStatus,
  deliverChatReply,
  deliverChatFrame,
  copyChatImage,
} from "./helpers";
import { fixture_toolSequenceEvents } from "./fixtures";
const meta: Meta<typeof CompactChat> = {
  component: CompactChat,
  title: "@alexgorbatchev/devhost-ui/devtools/features/agentChat/components/CompactChat",
  render: () => <ChatReloadScene />,
  beforeEach: () => installChatReloadServer(),
};
export default meta;
type Story = StoryObj<typeof meta>;

export const ToolbarTracksCollapsedChat: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await openSavedChatConversation(canvasElement);
    const toolbar = within(canvas.getByRole("toolbar", { name: "devhost" }));
    const chatButton = toolbar.getByRole("button", { name: "Chat" });
    expect(chatButton).toHaveAttribute("aria-busy", "false");
    expect(within(chatButton).getByTestId("Icon")).not.toHaveAttribute("data-spinning", "true");
    const toolbarBounds = toolbar.getByRole("group", { name: "Chat" }).getBoundingClientRect();

    deliverChatStatus("running");
    await waitFor(() => expect(chatButton).toHaveAttribute("aria-busy", "true"));
    expect(within(chatButton).getByTestId("Icon").getAnimations()).toHaveLength(1);
    const busyBounds = toolbar.getByRole("group", { name: "Chat" }).getBoundingClientRect();
    expect(busyBounds.left).toBeCloseTo(toolbarBounds.left);
    expect(busyBounds.width).toBeCloseTo(toolbarBounds.width);
    await userEvent.click(chatButton);
    expect(chatButton).toHaveAttribute("aria-expanded", "false");
    expect(canvas.queryByRole("complementary", { name: "Agent chat" })).toBeNull();
    expect(chatButton).toBeEnabled();
    expect(within(chatButton).getByTestId("Icon").getAnimations()).toHaveLength(1);

    deliverChatStatus("requires_action");
    await waitFor(() => expect(chatButton).toHaveAttribute("aria-busy", "true"));
    deliverChatStatus("idle");
    await waitFor(() => expect(chatButton).toHaveAttribute("aria-busy", "false"));
    expect(within(chatButton).getByTestId("Icon")).not.toHaveAttribute("data-spinning", "true");
    await userEvent.click(chatButton);
    expect(canvas.getByRole("complementary", { name: "Agent chat" })).toBeVisible();
  },
};

export const ComposerButtonsRespondInBothViews: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await openSavedChatConversation(canvasElement);
    for (const view of ["Compact Chat", "Expand Chat"]) {
      await userEvent.click(await canvas.findByRole("button", { name: view }));
      const panel = within(canvas.getByRole("complementary", { name: "Agent chat" }));
      const send = await panel.findByRole("button", { name: "Send Message" });
      expect(send).toBeDisabled();
      const share = panel.getByRole("button", { name: "Share Tab" });
      const header = panel.getByRole("heading", { level: 2 }).getBoundingClientRect();
      await nativeUserEvent.mouse("mouseMoved", { x: header.left + 8, y: header.top + 8 });
      const bounds = share.getBoundingClientRect();
      const normal = getComputedStyle(share).backgroundImage;
      await nativeUserEvent.mouse("mouseMoved", {
        x: bounds.left + bounds.width / 2,
        y: bounds.top + bounds.height / 2,
      });
      expect(getComputedStyle(share).backgroundImage).not.toBe(normal);
      expect(share.getBoundingClientRect().toJSON()).toEqual(bounds.toJSON());
      const composer = panel.getByRole("textbox", { name: "Message input" });
      await userEvent.type(composer, "Draft");
      expect(send).toBeEnabled();
      await userEvent.clear(composer);
      expect(send).toBeDisabled();
    }
  },
};

export const StopGenerationInBothViews: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await openSavedChatConversation(canvasElement);
    for (const [index, view] of ["Compact Chat", "Expand Chat"].entries()) {
      await userEvent.click(canvas.getByRole("button", { name: view }));
      deliverChatStatus("running");
      const stop = await canvas.findByRole("button", { name: "Stop Generating" });
      const glyph = stop.querySelector("svg rect");
      if (!glyph) throw new Error("Chat stop glyph is missing");
      const bounds = glyph.getBoundingClientRect();
      expect(bounds.width).toBe(9);
      expect(bounds.height).toBe(9);
      expect(getComputedStyle(glyph).fill).toBe(getComputedStyle(glyph).color);
      await userEvent.click(stop);
      await waitFor(() => expect(readSentChatCommands()).toHaveLength(index + 1));
      expect(readSentChatCommands().at(-1)).toEqual({ type: "interrupt" });
      deliverChatStatus("idle");
      await waitFor(() => expect(canvas.queryByRole("button", { name: "Stop Generating" })).toBeNull());
    }
  },
};

export const CompactReplyCycle: Story = {
  render: () => <ChatReloadScene />,
  beforeEach: () => installChatReloadServer(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await openSavedChatConversation(canvasElement);
    const panel = canvas.getByRole("complementary", { name: "Agent chat" });
    const expandedHeight = panel.getBoundingClientRect().height;
    await userEvent.click(canvas.getByRole("button", { name: "Compact Chat" }));
    expect(panel.getBoundingClientRect().height).toBeLessThan(expandedHeight / 2);
    const latest = within(canvas.getByRole("region", { name: "Latest agent response" }));
    expect(latest.getByText(/^Reply 30:/)).toBeVisible();
    expect(readContrastRatio(latest.getByText(/^Reply 30:/))).toBeGreaterThanOrEqual(4.5);
    expect(canvas.queryByText(/^Reply 1:/)).toBeNull();
    const composer = canvas.getByRole("textbox", { name: "Message input" });
    for (const [index, text] of ["Fix the heading", "Now fix the spacing"].entries()) {
      await userEvent.type(composer, text);
      await userEvent.keyboard("{Enter}");
      await latest.findByText("Working…");
      expect(canvas.getByRole("button", { name: "Chat" })).toHaveAttribute("aria-busy", "true");
      expect(readContrastRatio(latest.getByText("Working…"))).toBeGreaterThanOrEqual(4.5);
      expect(latest.queryByText(/^Reply 30:/)).toBeNull();
      expect(latest.queryByText("Live reply 31.")).toBeNull();
      await waitFor(() => expect(readSentChatCommands()).toHaveLength(index + 1));
      const command = z.object({ commandId: z.string(), text: z.string() }).parse(readSentChatCommands()[index]);
      expect(command.text).toBe(text);
      acknowledgeChatSend(command.commandId);
      await waitFor(() => expect(canvas.getByRole("button", { name: "Close Conversation" })).toBeEnabled());
      expect(canvas.getByRole("button", { name: "New Conversation" })).toBeEnabled();
      expect(latest.getByText("Working…")).toBeVisible();
      deliverChatStatus("running");
      await latest.findByText("Working…");
      deliverChatReply(31 + index);
      expect(await latest.findByText(`Live reply ${31 + index}.`)).toBeVisible();
      expect(latest.getByText("Working…")).toBeVisible();
      deliverChatStatus("idle");
      await latest.findByText(`Live reply ${31 + index}.`);
    }
    await userEvent.type(composer, "Keep this draft");
    await userEvent.click(canvas.getByRole("button", { name: "Expand Chat" }));
    await canvas.findByText(/^Reply 1:/);
    await canvas.findByText("Live reply 31.");
    expect(canvas.getByRole("textbox")).toHaveValue("Keep this draft");
    await userEvent.click(canvas.getByRole("button", { name: "Compact Chat" }));
    expect(canvas.getByRole("textbox")).toHaveValue("Keep this draft");
    expect(canvas.queryByText("Live reply 31.")).toBeNull();
  },
};

export const LightCompactReplyCycle: Story = {
  ...CompactReplyCycle,
  globals: { devhostTheme: "light" },
  play: CompactReplyCycle.play,
};

export const CompactShowsLiveToolActivity: Story = {
  beforeEach: () => installChatReloadServer(fixture_toolSequenceEvents),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await openSavedChatConversation(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Compact Chat" }));
    const latest = within(canvas.getByRole("region", { name: "Latest agent response" }));
    expect(await latest.findByRole("button", { name: "3 tool calls" })).toBeVisible();
    expect(latest.getByText("Commands finished.")).toBeVisible();

    deliverChatStatus("running");
    deliverChatFrame({
      method: "item/started",
      params: { turnId: "next-turn", item: { type: "reasoning", id: "analysis", summary: ["Check the workspace."] } },
    });
    deliverChatFrame({
      method: "item/started",
      params: {
        turnId: "next-turn",
        item: { type: "commandExecution", id: "check", status: "inProgress", command: "bun test" },
      },
    });
    expect(await latest.findByText("Working…")).toBeVisible();
    expect(latest.getByRole("button", { name: /reasoning|thinking/i })).toBeVisible();
    await userEvent.click(await latest.findByRole("button", { name: /1 tool call/i }));
    await waitFor(() => expect(latest.getByRole("button", { name: /command/i })).toBeVisible());
    expect(latest.queryByText("Commands finished.")).toBeNull();
    deliverChatStatus("requires_action");
    expect(await latest.findByText("Waiting for your response…")).toBeVisible();
    expect(latest.getByRole("button", { name: /command/i })).toBeVisible();
  },
};

export const WaitingForNativeResponse: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await openSavedChatConversation(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Compact Chat" }));
    const latest = within(canvas.getByRole("region", { name: "Latest agent response" }));
    deliverChatStatus("requires_action");
    await latest.findByText("Waiting for your response…");
    expect(latest.getByText(/^Reply 30:/)).toBeVisible();
    expect(canvas.getByRole("button", { name: "New Conversation" })).toBeEnabled();
    deliverChatStatus("idle");
    await latest.findByText(/^Reply 30:/);
    expect(canvas.getByRole("button", { name: "New Conversation" })).toBeEnabled();
  },
};

export const FailedSendRestoresDraftAndPreviousReply: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await openSavedChatConversation(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Compact Chat" }));
    const latest = within(canvas.getByRole("region", { name: "Latest agent response" }));
    const composer = canvas.getByRole("textbox", { name: "Message input" });
    await userEvent.type(composer, "Retry this message");
    await userEvent.keyboard("{Enter}");
    await latest.findByText("Working…");
    await waitFor(() => expect(readSentChatCommands()).toHaveLength(1));
    const command = z.object({ commandId: z.string() }).parse(readSentChatCommands()[0]);
    acknowledgeChatSend(command.commandId, "Message delivery rejected");
    await canvas.findByText("Message delivery rejected");
    await waitFor(() => expect(composer).toHaveValue("Retry this message"));
    expect(latest.getByText(/^Reply 30:/)).toBeVisible();
    expect(latest.queryByText("Working…")).toBeNull();
    expect(canvas.getByRole("button", { name: "New Conversation" })).toBeEnabled();
  },
};

export const CompactPasteImage: Story = {
  render: () => <ChatReloadScene />,
  beforeEach: () => installChatReloadServer(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await openSavedChatConversation(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Compact Chat" }));
    await copyChatImage();
    await nativeUserEvent.click(canvas.getByRole("textbox", { name: "Message input" }));
    await nativeUserEvent.press("ControlOrMeta+v");
    await canvas.findByRole("button", { name: /^Remove .*\.png$/ });
    await userEvent.click(canvas.getByRole("button", { name: "Expand Chat" }));
    await canvas.findByRole("button", { name: /^Remove .*\.png$/ });
    await userEvent.click(canvas.getByRole("button", { name: "Compact Chat" }));
    await canvas.findByRole("button", { name: /^Remove .*\.png$/ });
    await userEvent.click(canvas.getByRole("button", { name: "Send Message" }));
    await waitFor(() => expect(readSentChatCommands()).toHaveLength(1));
    const command = z
      .object({ commandId: z.string(), images: z.array(z.object({ dataURL: z.string() })) })
      .parse(readSentChatCommands()[0]);
    expect(command.images).toEqual([{ dataURL: expect.stringMatching(/^data:image\/png;base64,/) }]);
    acknowledgeChatSend(command.commandId);
    await waitFor(() => expect(canvas.queryByRole("button", { name: /^Remove .*\.png$/ })).toBeNull());
  },
};
