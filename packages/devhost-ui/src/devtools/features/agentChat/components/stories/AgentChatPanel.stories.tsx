import type { Meta, StoryObj } from "@storybook/react";
import { expect, userEvent, waitFor, within } from "storybook/test";
import { nativeStoryInput as nativeUserEvent } from "../../../../../../test-support/nativeStoryInput";
import { AgentChatPanel } from "../AgentChatPanel";
import { createDevtoolsSettingsStore } from "../../../../shared/createDevtoolsSettingsStore";
import { z } from "zod";
import {
  ChatPreparationScene,
  ChatReloadScene,
  InjectedChatScene,
  chooseChatSetting,
  PageChatScene,
  deliverChatFrame,
  deliverChatReply,
  deliverChatStatus,
  isChatViewportAtBottom,
  installCatalogThatRecovers,
  installChatReloadServer,
  installChatTargetServer,
  installHotReloadPage,
  installPageChatCatalog,
  openSavedChatConversation,
  readChatViewport,
  readOfferedConversations,
  readSavedChatPanelPosition,
  readSentChatCommands,
  readToolbarPopupRectangle,
  reportRunningAgents,
  saveChatPanelPosition,
  acknowledgeChatSend,
  copyChatImage,
} from "./helpers";
import { fixture_devhostSession, fixture_reloadSession, fixture_toolSequenceEvents } from "./fixtures";
import type { IAnnotationPoint } from "../../../visualAnnotations/types";
import type { DevtoolsPosition } from "../../../../shared/devtoolsConfig";
import type { RunningAgent } from "../../../../shared/readRunningAgents";
import {
  devtoolsStoryShadowRootHostTestId,
  readDevtoolsStoryShadowCanvas,
  readShadowRoot,
} from "../../../../shared/components/stories/helpers";

const meta: Meta<typeof AgentChatPanel> = {
  component: AgentChatPanel,
  title: "@alexgorbatchev/devhost-ui/devtools/features/agentChat/components/AgentChatPanel",
  render: () => <PageChatScene />,
  beforeEach: installPageChatCatalog,
  parameters: {
    viewport: {
      options: {
        chatMobile: { name: "Mobile chat", styles: { width: "320px", height: "568px" }, type: "mobile" },
      },
    },
  },
};
export default meta;
type Story = StoryObj<typeof meta>;

const openAgent: RunningAgent = {
  key: "codex:1",
  harness: "codex",
  state: "idle",
  subdirectory: ".",
  lastActivity: 1,
  isOwned: true,
};

function installPositionedToolbar(position: DevtoolsPosition): VoidFunction {
  const restore = installChatReloadServer([], "", [], position);
  reportRunningAgents([openAgent]);
  return restore;
}

export const OpensAtTheBottomEdgeOfToolbarPopups: Story = {
  render: () => <ChatReloadScene />,
  beforeEach: () => installPositionedToolbar("bottom-right"),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const popup = await readToolbarPopupRectangle(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Chat" }));
    const panel = await canvas.findByRole("complementary", { name: "Agent chat" });
    expect(panel.getBoundingClientRect().bottom).toBeCloseTo(popup.bottom, 0);
    await userEvent.click(canvas.getByRole("button", { name: "Expand Chat" }));
    await canvas.findByRole("button", { name: "Compact Chat" });
    expect(panel.getBoundingClientRect().bottom).toBeCloseTo(popup.bottom, 0);
    expect(panel.getBoundingClientRect().top).toBeGreaterThan(0);
  },
};

export const OpensAtTheTopEdgeOfToolbarPopups: Story = {
  render: () => <ChatReloadScene />,
  beforeEach: () => installPositionedToolbar("top-right"),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const popup = await readToolbarPopupRectangle(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Chat" }));
    const panel = await canvas.findByRole("complementary", { name: "Agent chat" });
    expect(panel.getBoundingClientRect().top).toBeCloseTo(popup.top, 0);
    await userEvent.click(canvas.getByRole("button", { name: "Expand Chat" }));
    await canvas.findByRole("button", { name: "Compact Chat" });
    expect(panel.getBoundingClientRect().top).toBeCloseTo(popup.top, 0);
    expect(panel.getBoundingClientRect().bottom).toBeLessThan(window.innerHeight);
  },
};

export const OpensAboveTheMobileBadge: Story = {
  render: () => <ChatReloadScene />,
  beforeEach: () => installPositionedToolbar("bottom-right"),
  globals: { viewport: { value: "chatMobile", isRotated: false } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: /Devhost controls for / }));
    const toolbar = canvas.getByRole("toolbar", { name: "devhost" });
    const panel = await openChatPanel(canvasElement);
    expect(panel.getBoundingClientRect().bottom).toBeLessThanOrEqual(toolbar.getBoundingClientRect().top);
    await waitFor(() => expect(canvas.queryByRole("region", { name: "Devhost controls" })).toBeNull());
  },
};

async function openChatPanel(canvasElement: HTMLElement): Promise<HTMLElement> {
  const canvas = within(canvasElement);
  await userEvent.click(canvas.getByRole("button", { name: "Chat" }));
  return await canvas.findByRole("complementary", { name: "Agent chat" });
}

async function dragChatHeader(panel: HTMLElement, by: IAnnotationPoint): Promise<void> {
  const header = panel.querySelector("header");
  if (header === null) throw new Error("The chat panel has no header.");
  await nativeUserEvent.drag(header, header, {
    sourcePosition: { x: 120, y: 8 },
    targetPosition: { x: 120 + by.x, y: 8 + by.y },
  });
}

async function scrollChatViewport(viewport: HTMLDivElement, deltaY: number): Promise<void> {
  const expectedTop = Math.max(0, Math.min(viewport.scrollHeight - viewport.clientHeight, viewport.scrollTop + deltaY));
  if (Math.abs(viewport.scrollTop - expectedTop) <= 1) return;
  const ended = Promise.withResolvers<void>();
  const onEnd = (): void => {
    if (Math.abs(viewport.scrollTop - expectedTop) > 1) return;
    viewport.removeEventListener("scrollend", onEnd);
    ended.resolve();
  };
  viewport.addEventListener("scrollend", onEnd);
  try {
    await nativeUserEvent.wheel(viewport, { delta: { y: deltaY } });
    await ended.promise;
  } finally {
    viewport.removeEventListener("scrollend", onEnd);
  }
}

export const DraggingTheHeaderMovesThePanelAndSavesIt: Story = {
  render: () => <ChatReloadScene />,
  beforeEach: () => installChatReloadServer([], "", []),
  play: async ({ canvasElement }) => {
    const panel = await openChatPanel(canvasElement);
    const before = panel.getBoundingClientRect();
    await dragChatHeader(panel, { x: -200, y: -100 });
    await waitFor(() => expect(panel.getBoundingClientRect().left).toBeCloseTo(before.left - 200, 0));
    expect(panel.getBoundingClientRect().top).toBeCloseTo(before.top - 100, 0);
    await waitFor(() => expect(readSavedChatPanelPosition()).toMatchObject({ left: before.left - 200 }));
  },
};

export const DraggingFromAHeaderButtonMovesNothing: Story = {
  render: () => <ChatReloadScene />,
  beforeEach: () => installChatReloadServer([], "", []),
  play: async ({ canvasElement }) => {
    const panel = await openChatPanel(canvasElement);
    const before = panel.getBoundingClientRect();
    const expand = within(panel).getByRole("button", { name: "Expand Chat" });
    await nativeUserEvent.drag(expand, panel, { targetPosition: { x: 20, y: 200 } });
    expect(panel.getBoundingClientRect().left).toBe(before.left);
    expect(readSavedChatPanelPosition()).toBeNull();
  },
};

export const ChoosingInADialogFromTheHeaderMovesNothing: Story = {
  render: () => <ChatReloadScene />,
  beforeEach: () => installChatReloadServer(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const panel = await openChatPanel(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Chat Settings" }));
    await chooseChatSetting(canvas, "Conversation", "codex · saved-conversation");
    await userEvent.keyboard("{Escape}");
    expect(panel.style.left).toBe("");
    expect(readSavedChatPanelPosition()).toBeNull();
  },
};

export const ArrowKeysMoveThePanelAndHomeReturnsIt: Story = {
  render: () => <ChatReloadScene />,
  beforeEach: () => installChatReloadServer([], "", []),
  play: async ({ canvasElement }) => {
    const panel = await openChatPanel(canvasElement);
    const before = panel.getBoundingClientRect();
    within(panel).getByRole("button", { name: "Move Chat Panel" }).focus();
    await userEvent.keyboard("{ArrowLeft}");
    await waitFor(() => expect(panel.getBoundingClientRect().left).toBeLessThan(before.left));
    await waitFor(() => expect(readSavedChatPanelPosition()).not.toBeNull());
    await userEvent.keyboard("{Home}");
    await waitFor(() => expect(panel.getBoundingClientRect().left).toBeCloseTo(before.left, 0));
    await waitFor(() => expect(readSavedChatPanelPosition()).toBeNull());
  },
};

export const RestoresTheSavedPositionInsideTheViewport: Story = {
  render: () => <ChatReloadScene />,
  beforeEach: () => {
    const restore = installChatReloadServer([], "", []);
    saveChatPanelPosition({ left: 9000, top: 9000 });
    return restore;
  },
  play: async ({ canvasElement }) => {
    const panel = await openChatPanel(canvasElement);
    await waitFor(() => expect(panel.style.left).not.toBe(""));
    const header = panel.querySelector("header");
    expect(panel.getBoundingClientRect().right).toBeLessThanOrEqual(document.documentElement.clientWidth);
    expect(header?.getBoundingClientRect().bottom).toBeLessThanOrEqual(document.documentElement.clientHeight);
  },
};

export const MoveChatReturnsADraggedPanelToItsDock: Story = {
  render: () => <ChatReloadScene />,
  beforeEach: () => {
    const restore = installChatReloadServer([], "", []);
    saveChatPanelPosition({ left: 40, top: 40 });
    return restore;
  },
  play: async ({ canvasElement }) => {
    const panel = await openChatPanel(canvasElement);
    await waitFor(() => expect(panel.style.left).toBe("40px"));
    await userEvent.click(within(panel).getByRole("button", { name: "Move Chat To Left" }));
    await waitFor(() => expect(panel.style.left).toBe(""));
    expect(within(panel).getByRole("button", { name: "Move Chat To Left" })).toBeVisible();
    await waitFor(() => expect(readSavedChatPanelPosition()).toBeNull());
  },
};

export const ExpandedChatKeepsItsHeightWhereItWasMoved: Story = {
  render: () => <ChatReloadScene />,
  beforeEach: () => {
    const restore = installChatReloadServer([], "", []);
    saveChatPanelPosition({ left: 40, top: 40 });
    return restore;
  },
  play: async ({ canvasElement }) => {
    const panel = await openChatPanel(canvasElement);
    await waitFor(() => expect(panel.style.left).toBe("40px"));
    await userEvent.click(within(panel).getByRole("button", { name: "Expand Chat" }));
    await waitFor(() => expect(panel.getBoundingClientRect().height).toBeGreaterThan(400));
    expect(panel.getBoundingClientRect().top).toBeCloseTo(40, 0);
  },
};

export const PhonesKeepTheDockedLayout: Story = {
  render: () => <ChatReloadScene />,
  globals: { viewport: { value: "chatMobile", isRotated: false } },
  beforeEach: () => {
    const restore = installChatReloadServer([], "", []);
    saveChatPanelPosition({ left: 40, top: 40 });
    return restore;
  },
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("button", { name: /Devhost controls for / }));
    const panel = await openChatPanel(canvasElement);
    expect(panel.style.left).toBe("");
    expect(within(panel).queryByRole("button", { name: "Move Chat Panel" })).toBeNull();
  },
};

export const FollowUpsDuringActiveTurn: Story = {
  render: () => <ChatReloadScene />,
  beforeEach: () => installChatReloadServer(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await openSavedChatConversation(canvasElement);
    deliverChatStatus("running");
    await canvas.findByText("codex · running");
    const composer = canvas.getByRole("textbox", { name: "Message input" });
    for (const [index, text] of ["Fix the heading", "Also adjust the spacing"].entries()) {
      await userEvent.type(composer, text);
      if (index === 0) await userEvent.click(canvas.getByRole("button", { name: "Send Message" }));
      else await userEvent.keyboard("{Enter}");
      await waitFor(() => expect(readSentChatCommands()).toHaveLength(index + 1));
      const command = z.object({ commandId: z.string(), text: z.string() }).parse(readSentChatCommands()[index]);
      expect(command.text).toBe(text);
      acknowledgeChatSend(command.commandId);
      await waitFor(() => expect(canvas.queryByRole("button", { name: "Close Conversation" })).toBeEnabled());
    }
    expect(canvas.getByText("codex · running")).toBeVisible();
  },
};

export const PasteImageDuringActiveTurn: Story = {
  render: () => <ChatReloadScene />,
  beforeEach: () => installChatReloadServer(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await openSavedChatConversation(canvasElement);
    deliverChatStatus("running");
    await canvas.findByText("codex · running");
    await copyChatImage();
    const composer = canvas.getByRole("textbox", { name: "Message input" });
    await nativeUserEvent.click(composer);
    await nativeUserEvent.press("ControlOrMeta+v");
    await waitFor(() => expect(canvas.getByRole("button", { name: /^Remove .*\.png$/ })).toBeVisible());
    await nativeUserEvent.press("Enter");
    await waitFor(() => expect(readSentChatCommands()).toHaveLength(1));
    const command = z
      .object({ commandId: z.string(), text: z.string(), images: z.array(z.object({ dataURL: z.string() })) })
      .parse(readSentChatCommands()[0]);
    expect(command.text).toBe("");
    expect(command.images).toEqual([{ dataURL: expect.stringMatching(/^data:image\/png;base64,/) }]);
    acknowledgeChatSend(command.commandId, "Image delivery rejected");
    await canvas.findByText("Image delivery rejected");
    await waitFor(() => expect(canvas.getByRole("button", { name: /^Remove .*\.png$/ })).toBeVisible());
    await userEvent.click(canvas.getByRole("button", { name: "Send Message" }));
    await waitFor(() => expect(readSentChatCommands()).toHaveLength(2));
    const retried = z.object({ commandId: z.string(), images: z.unknown() }).parse(readSentChatCommands()[1]);
    expect(retried.images).toEqual(command.images);
    acknowledgeChatSend(retried.commandId);
    await waitFor(() => expect(canvas.queryByRole("button", { name: /^Remove .*\.png$/ })).toBeNull());
  },
};

export const EscapeInInjectedComposerInterruptsTurn: Story = {
  render: () => <InjectedChatScene />,
  beforeEach: () => installChatReloadServer(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const shadowCanvas = await readDevtoolsStoryShadowCanvas(canvasElement);
    const shadowRoot = readShadowRoot(
      canvas.getByTestId(devtoolsStoryShadowRootHostTestId),
      "The story did not attach a devtools shadow root.",
    );
    await userEvent.click(await shadowCanvas.findByRole("button", { name: "Chat" }));
    await userEvent.click(shadowCanvas.getByRole("button", { name: "Chat Settings" }));
    await chooseChatSetting(shadowCanvas, "Conversation", "codex · saved-conversation");
    await userEvent.keyboard("{Escape}");
    await shadowCanvas.findByText("codex · idle");
    deliverChatStatus("running");
    await shadowCanvas.findByText("codex · running");
    const composer = shadowCanvas.getByRole("textbox", { name: "Message input" });
    await nativeUserEvent.click(composer);
    expect(shadowRoot.activeElement).toBe(composer);
    await nativeUserEvent.press("Escape");
    await waitFor(() => expect(readSentChatCommands()).toContainEqual({ type: "interrupt" }));
  },
};

export const DirectoryToggleSwitchesToDevhostCheckout: Story = {
  render: () => <ChatReloadScene />,
  beforeEach: () => installChatTargetServer(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Chat" }));
    const directory = within(canvas.getByRole("group", { name: "Chat Directory" }));
    expect(directory.getByRole("button", { name: "Project" })).toHaveAttribute("aria-pressed", "true");
    expect(await readOfferedConversations(canvasElement)).toEqual(["New conversation", "codex · saved-conversation"]);

    await userEvent.click(directory.getByRole("button", { name: "devhost" }));
    expect(await readOfferedConversations(canvasElement)).toEqual(["New conversation", "codex · devhost-conversation"]);

    await userEvent.click(canvas.getByRole("button", { name: "Reload devtools" }));
    const reloaded = within(await canvas.findByRole("group", { name: "Chat Directory" }));
    expect(reloaded.getByRole("button", { name: "devhost" })).toHaveAttribute("aria-pressed", "true");

    await userEvent.click(reloaded.getByRole("button", { name: "Project" }));
    expect(await readOfferedConversations(canvasElement)).toEqual(["New conversation", "codex · saved-conversation"]);
  },
};

export const DirectoryToggleNeedsDevhostCheckout: Story = {
  render: () => <ChatReloadScene />,
  beforeEach: () => installChatReloadServer(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Chat" }));
    await canvas.findByRole("complementary", { name: "Agent chat" });
    expect(canvas.queryByRole("group", { name: "Chat Directory" })).toBeNull();
  },
};

export const ReloadRestoresConversationView: Story = {
  render: () => <ChatReloadScene />,
  beforeEach: () => installChatReloadServer(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Chat" }));
    await userEvent.click(canvas.getByRole("button", { name: "Chat Settings" }));
    await chooseChatSetting(canvas, "Conversation", "codex · saved-conversation");
    await userEvent.keyboard("{Escape}");
    await userEvent.click(canvas.getByRole("button", { name: "Expand Chat" }));
    await userEvent.click(canvas.getByRole("button", { name: "Move Chat To Left" }));
    const composer = await canvas.findByRole("textbox");
    await userEvent.type(composer, "Keep this unsent review");
    const viewport = readChatViewport(canvas.getByRole("complementary", { name: "Agent chat" }));
    await waitFor(() => expect(viewport.scrollHeight).toBeGreaterThan(viewport.clientHeight + 1000));
    await document.fonts.ready;
    await waitFor(() => expect(viewport.scrollTop).toBeGreaterThan(0));
    const initialScrollHeight = viewport.scrollHeight;
    await scrollChatViewport(viewport, -100000);
    expect(viewport.scrollTop).toBe(0);
    await scrollChatViewport(viewport, 400);
    await waitFor(() => expect(within(viewport).getAllByRole("button", { name: "Copy" }).length).toBeGreaterThan(1));
    expect(viewport.scrollHeight).toBe(initialScrollHeight);
    expect(viewport.scrollTop).toBeCloseTo(400, 0);
    await userEvent.click(canvas.getByRole("button", { name: "Collapse Chat" }));
    const savedScroll = createDevtoolsSettingsStore(
      { projectRootPath: fixture_reloadSession.projectRootPath, pageURL: window.location.href },
      () => localStorage,
    ).getState().chat.scroll;
    expect(savedScroll?.top).toBeCloseTo(400, 0);
    const position = savedScroll?.top ?? 0;
    await userEvent.click(canvas.getByRole("button", { name: "Reload devtools" }));
    await expect(canvas.getByRole("button", { name: "Chat" })).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(canvas.getByRole("button", { name: "Chat" }));
    await expect(canvas.getByRole("button", { name: "Move Chat To Right" })).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Compact Chat" })).toBeVisible();
    await expect(await canvas.findByRole("textbox")).toHaveValue("Keep this unsent review");
    const restored = readChatViewport(canvas.getByRole("complementary", { name: "Agent chat" }));
    await waitFor(() => expect(restored.scrollTop).toBeCloseTo(position, 0));
    await userEvent.click(canvas.getByRole("button", { name: "Reload devtools" }));
    await expect(canvas.getByRole("button", { name: "Chat" })).toHaveAttribute("aria-expanded", "true");
    await expect(canvas.getByRole("button", { name: "Compact Chat" })).toBeVisible();
    await expect(await canvas.findByRole("textbox")).toHaveValue("Keep this unsent review");
  },
};

export const SequentialToolCallsShareOneGroup: Story = {
  render: () => <ChatReloadScene />,
  beforeEach: () => installChatReloadServer(fixture_toolSequenceEvents),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await openSavedChatConversation(canvasElement);
    const tools = await canvas.findByRole("button", { name: "3 tool calls" });
    expect(canvas.queryByText("1 tool call")).toBeNull();
    // Thread messages fade in from transparent, so wait for the end of the animation.
    const reply = await canvas.findByText("Commands finished.");
    await waitFor(() => expect(reply).toBeVisible());
    const viewport = readChatViewport(canvas.getByRole("complementary", { name: "Agent chat" }));
    await waitFor(() => {
      for (const message of viewport.querySelectorAll('[data-role="assistant"]'))
        expect(message.getAnimations().filter((animation) => animation.playState === "running")).toHaveLength(0);
    });
    const toolsBounds = tools.getBoundingClientRect();
    const replyTop = reply.getBoundingClientRect().top;
    const scrollHeight = viewport.scrollHeight;
    await nativeUserEvent.mouse("mouseMoved", {
      x: toolsBounds.x + toolsBounds.width / 2,
      y: toolsBounds.y + toolsBounds.height / 2,
    });
    await waitFor(() => expect(within(viewport).getAllByRole("button", { name: "Copy" })).toHaveLength(2));
    expect(tools.getBoundingClientRect().top).toBeCloseTo(toolsBounds.top);
    expect(reply.getBoundingClientRect().top).toBeCloseTo(replyTop);
    expect(viewport.scrollHeight).toBe(scrollHeight);
  },
};

const sentChatText = z.object({ commandId: z.string(), text: z.string() });

export const DisableReloadsAsksTheAgentOnce: Story = {
  render: () => <ChatReloadScene />,
  beforeEach: () => installHotReloadPage(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await openSavedChatConversation(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Collapse Chat" }));
    expect(await canvas.findByText("Bun hot reloading is on")).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Disable Reloads" }));
    await waitFor(() => expect(readSentChatCommands()).toHaveLength(1));
    expect(await canvas.findByRole("complementary", { name: "Agent chat" })).toBeVisible();
    expect(canvas.queryByTestId("HotReloadNotice")).toBeNull();
    const command = sentChatText.parse(readSentChatCommands()[0]);
    expect(command.text).toContain("runs Bun hot reloading");
    acknowledgeChatSend(command.commandId);
    await waitFor(() => expect(canvas.queryByRole("button", { name: "Close Conversation" })).toBeEnabled());
    expect(readSentChatCommands()).toHaveLength(1);
    expect(canvas.queryByTestId("HotReloadNotice")).toBeNull();
    await userEvent.click(canvas.getByRole("button", { name: "Reload devtools" }));
    expect(await canvas.findByTestId("HotReloadNotice")).toBeVisible();
  },
};

export const DisableReloadsDuringARunningTurnStaysHiddenAcrossReloads: Story = {
  render: () => <ChatReloadScene />,
  beforeEach: () => installHotReloadPage(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await openSavedChatConversation(canvasElement);
    deliverChatStatus("running");
    await canvas.findByText("codex · running");
    await userEvent.click(await canvas.findByRole("button", { name: "Disable Reloads" }));
    await waitFor(() => expect(readSentChatCommands()).toHaveLength(1));
    const { commandId } = sentChatText.parse(readSentChatCommands()[0]);
    acknowledgeChatSend(commandId, undefined, "queued");
    expect(await canvas.findByTestId("ChatDeliveryStatus")).toHaveTextContent("Queued.");

    // The agent's own edit reloads the page while it still has the request.
    await userEvent.click(canvas.getByRole("button", { name: "Reload devtools" }));
    await canvas.findByText("codex · running");
    expect(canvas.queryByTestId("HotReloadNotice")).toBeNull();

    deliverChatFrame({
      method: "item/started",
      params: { item: { type: "userMessage", id: "request", clientId: commandId, content: [] } },
    });
    await userEvent.click(canvas.getByRole("button", { name: "Reload devtools" }));
    await canvas.findByText("codex · running");
    expect(canvas.queryByTestId("HotReloadNotice")).toBeNull();
    expect(readSentChatCommands()).toHaveLength(0);

    // Only the end of its turn hands the page back: the request is over, and the client is still loaded.
    deliverChatFrame({ method: "turn/completed", params: { turn: { id: "turn", status: "completed" } } });
    deliverChatStatus("idle");
    expect(await canvas.findByTestId("HotReloadNotice")).toBeVisible();
  },
};

export const UnconfirmedDisableReloadsIsNotOfferedAgain: Story = {
  render: () => <ChatReloadScene />,
  beforeEach: () => installHotReloadPage(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await openSavedChatConversation(canvasElement);
    await userEvent.click(await canvas.findByRole("button", { name: "Disable Reloads" }));
    await waitFor(() => expect(readSentChatCommands()).toHaveLength(1));
    deliverChatStatus("running");
    acknowledgeChatSend(sentChatText.parse(readSentChatCommands()[0]).commandId, undefined, "unconfirmed");
    expect(await canvas.findByTestId("ChatDeliveryStatus")).toHaveTextContent("Check the conversation");
    expect(canvas.queryByRole("alert")).toBeNull();
    expect(canvas.queryByTestId("HotReloadNotice")).toBeNull();
  },
};

export const DisableReloadsJoinsTheOneRunningConversation: Story = {
  render: () => <ChatReloadScene />,
  beforeEach: () => installHotReloadPage(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole("button", { name: "Disable Reloads" }));
    await waitFor(() => expect(readSentChatCommands()).toHaveLength(1));
    expect(
      await canvas.findByText(`Sent to the running conversation codex · ${fixture_reloadSession.id}.`),
    ).toBeVisible();
    expect(canvas.queryByRole("alertdialog")).toBeNull();
  },
};

export const DisableReloadsAsksWhichConversationWhenSeveralRun: Story = {
  render: () => <ChatReloadScene />,
  beforeEach: () => installHotReloadPage("", [fixture_reloadSession, { ...fixture_reloadSession, id: "second" }]),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole("button", { name: "Disable Reloads" }));
    const prompt = within(await canvas.findByRole("alertdialog"));
    expect(prompt.getByText(/Which one should get this request/)).toBeVisible();
    await userEvent.click(prompt.getByRole("button", { name: "codex · second" }));
    await waitFor(() => expect(readSentChatCommands()).toHaveLength(1));
    expect(await canvas.findByText("Sent to the running conversation codex · second.")).toBeVisible();
  },
};

export const CancellingTheChoiceSendsNothing: Story = {
  render: () => <ChatReloadScene />,
  beforeEach: () => installHotReloadPage("", [fixture_reloadSession, { ...fixture_reloadSession, id: "second" }]),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole("button", { name: "Disable Reloads" }));
    await userEvent.click(within(await canvas.findByRole("alertdialog")).getByRole("button", { name: "Cancel" }));
    expect(await canvas.findByText("The request was not sent.")).toBeVisible();
    expect(await canvas.findByTestId("HotReloadNotice")).toBeVisible();
  },
};

const foreignAgent: RunningAgent = {
  key: "claude-code:1",
  harness: "claude-code",
  state: "waiting",
  name: "busy-agent",
  subdirectory: "packages/ui",
  lastActivity: 1,
  isOwned: false,
};

export const AsksBeforeStartingBesideAnAgentDevhostDidNotStart: Story = {
  render: () => <ChatReloadScene />,
  beforeEach: () => installChatReloadServer([], "", []),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    reportRunningAgents([foreignAgent]);
    await userEvent.click(canvas.getByRole("button", { name: "Chat" }));
    await userEvent.type(await canvas.findByRole("textbox", { name: "Message input" }), "Fix the heading");
    await userEvent.click(canvas.getByRole("button", { name: "Send Message" }));
    const prompt = within(await canvas.findByRole("alertdialog"));
    expect(prompt.getByText("claude-code (busy-agent) is waiting for approval in packages/ui.")).toBeVisible();

    await userEvent.click(prompt.getByRole("button", { name: "Cancel" }));
    expect(await canvas.findByText("No conversation was started.")).toBeVisible();
    expect(canvas.getByRole("textbox", { name: "Message input" })).toHaveValue("Fix the heading");

    await userEvent.click(canvas.getByRole("button", { name: "Send Message" }));
    await userEvent.click(within(await canvas.findByRole("alertdialog")).getByRole("button", { name: "Start Anyway" }));
    await waitFor(() => expect(readSentChatCommands()).toHaveLength(1));
  },
};

export const IdleForeignAgentDoesNotInterrupt: Story = {
  render: () => <ChatReloadScene />,
  beforeEach: () => installChatReloadServer([], "", []),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    reportRunningAgents([{ ...foreignAgent, state: "idle" }]);
    await userEvent.click(canvas.getByRole("button", { name: "Chat" }));
    await userEvent.type(await canvas.findByRole("textbox", { name: "Message input" }), "Fix the heading");
    await userEvent.click(canvas.getByRole("button", { name: "Send Message" }));
    await waitFor(() => expect(readSentChatCommands()).toHaveLength(1));
    expect(canvas.queryByRole("alertdialog")).toBeNull();
  },
};

export const RunningAgentsReachTheToolbar: Story = {
  render: () => <ChatReloadScene />,
  beforeEach: () => {
    const restore = installChatReloadServer([], "", []);
    reportRunningAgents([foreignAgent]);
    return restore;
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole("button", { name: "Running agents: 1" }));
    expect(await canvas.findByText(/Waiting for approval · packages\/ui/)).toBeVisible();
  },
};

export const FailedDisableReloadsRequestOffersItAgain: Story = {
  render: () => <ChatReloadScene />,
  beforeEach: () => installHotReloadPage(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await openSavedChatConversation(canvasElement);
    await userEvent.click(await canvas.findByRole("button", { name: "Disable Reloads" }));
    await waitFor(() => expect(readSentChatCommands()).toHaveLength(1));
    acknowledgeChatSend(sentChatText.parse(readSentChatCommands()[0]).commandId, "Delivery rejected");
    expect(await canvas.findByText("Delivery rejected")).toBeVisible();
    expect(await canvas.findByTestId("HotReloadNotice")).toBeVisible();
  },
};

export const DisableReloadsReachesTheProjectFromTheDevhostTarget: Story = {
  render: () => <ChatReloadScene />,
  beforeEach: () => installHotReloadPage(fixture_devhostSession.projectRootPath),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Chat" }));
    const directory = within(await canvas.findByRole("group", { name: "Chat Directory" }));
    await userEvent.click(directory.getByRole("button", { name: "devhost" }));
    // Changing the target remounts chat, the directory toggle included.
    await waitFor(() =>
      expect(
        within(canvas.getByRole("group", { name: "Chat Directory" })).getByRole("button", { name: "devhost" }),
      ).toHaveAttribute("aria-pressed", "true"),
    );
    await userEvent.click(await canvas.findByRole("button", { name: "Disable Reloads" }));
    await waitFor(() => expect(readSentChatCommands()).toHaveLength(1));
    const reached = within(canvas.getByRole("group", { name: "Chat Directory" }));
    expect(reached.getByRole("button", { name: "Project" })).toHaveAttribute("aria-pressed", "true");
  },
};

export const DismissedHotReloadNoticeStaysDismissed: Story = {
  render: () => <ChatReloadScene />,
  beforeEach: () => installHotReloadPage(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByTestId("HotReloadNotice");
    await userEvent.click(canvas.getByRole("button", { name: "Dismiss" }));
    expect(canvas.queryByTestId("HotReloadNotice")).toBeNull();
    await userEvent.click(canvas.getByRole("button", { name: "Reload devtools" }));
    await canvas.findByRole("button", { name: "Chat" });
    expect(canvas.queryByTestId("HotReloadNotice")).toBeNull();
  },
};

export const RepliesFollowUntilReaderScrollsBack: Story = {
  render: () => <ChatReloadScene />,
  // The conversation starts empty, so the replies arriving live are what fill the view.
  beforeEach: () => installChatReloadServer([]),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Chat" }));
    await userEvent.click(canvas.getByRole("button", { name: "Chat Settings" }));
    await chooseChatSetting(canvas, "Conversation", "codex · saved-conversation");
    await userEvent.keyboard("{Escape}");
    await userEvent.click(canvas.getByRole("button", { name: "Expand Chat" }));
    const viewport = await waitFor(() => readChatViewport(canvas.getByRole("complementary", { name: "Agent chat" })));
    for (let sequence = 1; sequence <= 50; sequence += 1) {
      deliverChatReply(sequence);
      await canvas.findByText(`Live reply ${sequence}.`);
      await waitFor(() => expect(isChatViewportAtBottom(viewport)).toBe(true));
    }
    expect(viewport.scrollHeight).toBeGreaterThan(viewport.clientHeight * 2);
    // A short step back, inside the space the composer's top margin filled while the conversation was short.
    await nativeUserEvent.wheel(viewport, { delta: { y: -150 } });
    await waitFor(() => expect(isChatViewportAtBottom(viewport)).toBe(false));
    // The reader keeps their place: what they were reading stays where it was on screen.
    const reading = canvas.getByText("Live reply 48.");
    const readingTop = reading.getBoundingClientRect().top;
    deliverChatReply(51);
    await canvas.findByText("Live reply 51.");
    expect(reading.getBoundingClientRect().top).toBeCloseTo(readingTop, 0);
    expect(isChatViewportAtBottom(viewport)).toBe(false);
    await nativeUserEvent.wheel(viewport, { delta: { y: 100000 } });
    await waitFor(() => expect(isChatViewportAtBottom(viewport)).toBe(true));
    deliverChatReply(52);
    await canvas.findByText("Live reply 52.");
    await waitFor(() => expect(isChatViewportAtBottom(viewport)).toBe(true));
  },
};

export const PreparingSendKeepsConversationTarget: Story = {
  render: () => <ChatPreparationScene />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Chat Settings" }));
    await waitFor(() => expect(canvas.getByRole("combobox", { name: "Harness" })).toHaveTextContent("Codex"));
    await userEvent.keyboard("{Escape}");
    const composer = await canvas.findByRole("textbox");
    await userEvent.type(composer, "Keep my target while sharing");
    await userEvent.click(canvas.getByRole("button", { name: "Send Message" }));
    await userEvent.click(canvas.getByRole("button", { name: "Chat Settings" }));
    await expect(canvas.getByRole("combobox", { name: "Harness" })).toBeDisabled();
    await expect(canvas.getByRole("combobox", { name: "Model" })).toBeDisabled();
    await expect(canvas.getByRole("combobox", { name: "Conversation" })).toBeDisabled();
    await expect(within(canvas.getByRole("dialog")).queryByRole("button", { name: "New Conversation" })).toBeNull();
    await userEvent.keyboard("{Escape}");
    await expect(canvas.getByRole("button", { name: "New Conversation" })).toBeDisabled();
    await userEvent.click(canvas.getByRole("button", { name: "Cancel capture" }));
    await expect(composer).toHaveValue("Keep my target while sharing");
    await expect(canvas.getByRole("button", { name: "New Conversation" })).toBeEnabled();
  },
};

export const DiscoveredHarnessAndModel: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Open chat" }));
    await userEvent.click(canvas.getByRole("button", { name: "Chat Settings" }));
    const model = canvas.getByRole("combobox", { name: "Model" });
    await waitFor(() => expect(canvas.getByRole("combobox", { name: "Harness" })).toHaveTextContent("Codex"));
    await chooseChatSetting(canvas, "Model", "Discovered Codex model");
    await expect(model).toHaveTextContent("Discovered Codex model");
    await chooseChatSetting(canvas, "Harness", "Claude Code");
    // Another harness offers its own models and starts from its configured default.
    await expect(model).toHaveTextContent("Configured default");
    await userEvent.click(model);
    const options = within(await canvas.findByRole("listbox")).getAllByRole("option");
    await expect(options).toHaveLength(2);
    await expect(options[0]).toHaveAccessibleName("Configured default");
    await expect(options[1]).toHaveAccessibleName("Discovered Claude model");
    await userEvent.click(canvas.getByRole("option", { name: "Discovered Claude model" }));
    await expect(model).toHaveTextContent("Discovered Claude model");
  },
};

export const ComposerDraftSurvivesCollapse: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Open chat" }));
    await userEvent.type(canvas.getByRole("textbox"), "Keep this draft while I inspect the page");
    await userEvent.click(canvas.getByRole("button", { name: "Collapse Chat" }));
    await userEvent.click(canvas.getByRole("button", { name: "Page counter: 0" }));
    await userEvent.click(canvas.getByRole("button", { name: "Open chat" }));
    await expect(canvas.getByRole("textbox")).toHaveValue("Keep this draft while I inspect the page");
  },
};

export const ComposerStaysAtPanelBottom: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Open chat" }));
    const panel = canvas.getByRole("complementary", { name: "Agent chat" });
    const composer = await within(panel).findByRole("textbox");
    const send = within(panel).getByRole("button", { name: "Send Message" });
    expect(panel.getBoundingClientRect().bottom - send.getBoundingClientRect().bottom).toBeLessThan(100);
    await userEvent.type(composer, "Review the selected element");
    expect(panel.getBoundingClientRect().bottom - send.getBoundingClientRect().bottom).toBeLessThan(100);
  },
};

export const HostFontSizeDoesNotResizeChat: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Open chat" }));
    const chat = canvas.getByRole("complementary", { name: "Agent chat" });
    const width = chat.getBoundingClientRect().width;
    const originalSize = document.documentElement.style.fontSize;
    try {
      document.documentElement.style.fontSize = "32px";
      expect(chat.getBoundingClientRect().width).toBe(width);
      await expect(canvas.getByRole("textbox")).toBeVisible();
    } finally {
      document.documentElement.style.fontSize = originalSize;
    }
  },
};

export const ClientNavigationPreservesChat: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const originalURL = window.location.href;
    try {
      await userEvent.click(canvas.getByRole("button", { name: "Open chat" }));
      await userEvent.click(canvas.getByRole("button", { name: "Chat Settings" }));
      await waitFor(() => expect(canvas.getByRole("combobox", { name: "Harness" })).toHaveTextContent("Codex"));
      await chooseChatSetting(canvas, "Harness", "Claude Code");
      await chooseChatSetting(canvas, "Model", "Discovered Claude model");
      await userEvent.keyboard("{Escape}");
      await userEvent.type(await canvas.findByRole("textbox"), "Keep my page review");
      const nextURL = new URL(originalURL);
      nextURL.searchParams.set("page", "details");
      window.history.replaceState(window.history.state, "", nextURL);
      await userEvent.click(canvas.getByRole("button", { name: "Collapse Chat" }));
      await userEvent.click(canvas.getByRole("button", { name: "Open chat" }));
      await expect(canvas.getByRole("textbox")).toHaveValue("Keep my page review");
      await userEvent.click(canvas.getByRole("button", { name: "Chat Settings" }));
      await expect(canvas.getByRole("combobox", { name: "Harness" })).toHaveTextContent("Claude Code");
      await expect(canvas.getByRole("combobox", { name: "Model" })).toHaveTextContent("Discovered Claude model");
      await userEvent.keyboard("{Escape}");
      await expect(canvas.getByRole("textbox")).toHaveValue("Keep my page review");
    } finally {
      window.history.replaceState(window.history.state, "", originalURL);
    }
  },
};

export const MobileControlsRemainReachable: Story = {
  globals: { viewport: { value: "chatMobile", isRotated: false } },
  play: async ({ canvasElement }) => {
    expect(window.innerWidth).toBe(320);
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Open chat" }));
    const panel = canvas.getByRole("complementary", { name: "Agent chat" });
    const composer = await within(panel).findByRole("textbox");
    const controls = within(panel).getByRole("region", { name: "Chat settings and page context" });
    const bounds = panel.getBoundingClientRect();
    expect(bounds.left).toBeGreaterThanOrEqual(0);
    expect(bounds.right).toBeLessThanOrEqual(window.innerWidth);
    expect(composer.getBoundingClientRect().height).toBeGreaterThan(0);
    for (const button of within(panel)
      .getAllByRole("button")
      .filter((button) => !controls.contains(button))) {
      const rectangle = button.getBoundingClientRect();
      expect(rectangle.left).toBeGreaterThanOrEqual(bounds.left);
      expect(rectangle.right).toBeLessThanOrEqual(bounds.right);
      expect(rectangle.top).toBeGreaterThanOrEqual(bounds.top);
      expect(rectangle.bottom, button.outerHTML).toBeLessThanOrEqual(bounds.bottom);
    }
    await nativeUserEvent.click(canvas.getByRole("button", { name: "Box" }));
    const box = canvas.getByRole("button", { name: "Box" });
    await expect(box).toHaveAttribute("aria-pressed", "true");
    expect(box.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      canvas.getByRole("toolbar", { name: "Page Annotation Tools" }).getBoundingClientRect().bottom,
    );
    const drawing = canvas.getByRole("img", { name: "Annotation drawing canvas" });
    await nativeUserEvent.drag(drawing, drawing, {
      sourcePosition: { x: 20, y: 90 },
      targetPosition: { x: 90, y: 150 },
    });
    await canvas.findByRole("region", { name: "Page context" });
    expect(
      within(panel).getByRole("button", { name: "Send Message" }).getBoundingClientRect().bottom,
    ).toBeLessThanOrEqual(bounds.bottom);
    await userEvent.click(canvas.getByRole("button", { name: "Collapse Chat" }));
    await userEvent.click(canvas.getByRole("button", { name: "Page counter: 0" }));
    await expect(canvas.getByRole("button", { name: "Page counter: 1" })).toBeVisible();
  },
};

export const CloseKeepsConversationToResume: Story = {
  render: () => <ChatReloadScene />,
  beforeEach: () => installChatReloadServer(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await openSavedChatConversation(canvasElement);
    // Cancelling the confirmation keeps the conversation open.
    await userEvent.click(canvas.getByRole("button", { name: "Close Conversation" }));
    const cancelDialog = await canvas.findByRole("alertdialog", { name: "Close Conversation?" });
    await userEvent.click(within(cancelDialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(canvas.queryByRole("alertdialog", { name: "Close Conversation?" })).toBeNull());
    expect(canvas.getByText("codex · idle")).toBeVisible();
    // Confirming closes the session and leaves it listed for resume.
    await userEvent.click(canvas.getByRole("button", { name: "Close Conversation" }));
    const confirmDialog = await canvas.findByRole("alertdialog", { name: "Close Conversation?" });
    await userEvent.click(within(confirmDialog).getByRole("button", { name: "Close" }));
    await canvas.findByText("Chat with your configured coding agent.");
    await waitFor(() => expect(canvas.queryByRole("button", { name: "Close Conversation" })).toBeNull());
    // Closing stops the conversation; it stays offered so it can be resumed later.
    expect(await readOfferedConversations(canvasElement)).toEqual([
      "New conversation",
      "codex · saved-conversation · closed",
    ]);
  },
};

export const LoadsTheHarnessesAgainAfterAFailure: Story = {
  beforeEach: installCatalogThatRecovers,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Open chat" }));
    const alert = await canvas.findByRole("alert");
    expect(alert).toHaveTextContent("Could not load the harnesses");
    expect(alert).toHaveTextContent("devhost is restarting");
    await userEvent.click(within(alert).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(canvas.queryByRole("alert")).toBeNull());
    await userEvent.click(canvas.getByRole("button", { name: "Chat Settings" }));
    await chooseChatSetting(canvas, "Harness", "Claude Code");
  },
};

export const HeaderShowsHarnessLogoSpinnerAndCompactState: Story = {
  render: () => <ChatReloadScene />,
  beforeEach: () => installChatReloadServer(fixture_toolSequenceEvents),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await openSavedChatConversation(canvasElement);
    const panel = canvas.getByRole("complementary", { name: "Agent chat" });
    const header = panel.querySelector("header");
    expect(header).not.toBeNull();
    expect(panel.querySelector("footer")).toBeNull();
    // Idle Codex session renders the OpenAI logo in the header move button. The heading shows only the
    // harness; the status is announced to assistive technology but takes no visible space.
    const moveHandle = within(header!).getByRole("button", { name: "Move Chat Panel" });
    expect(within(moveHandle).getByTestId("OpenAILogo")).toBeVisible();
    expect(within(header!).getByRole("status")).toHaveTextContent("codex · idle");
    expect(within(header!).getByText("codex")).toBeVisible();
    expect(within(header!).getByText("codex · idle").getBoundingClientRect().width).toBeLessThanOrEqual(1);
    // Compact Chat button stays visually neutral when expanded (no aria-expanded gray background).
    const compactButton = within(header!).getByRole("button", { name: "Compact Chat" });
    expect(compactButton).not.toHaveAttribute("aria-expanded");
    expect(getComputedStyle(compactButton).backgroundColor).toBe("rgba(0, 0, 0, 0)");
    // Running status replaces the logo with a spinning progress icon.
    deliverChatStatus("running");
    await within(header!).findByText("codex · running");
    expect(within(moveHandle).queryByTestId("OpenAILogo")).toBeNull();
    expect(within(moveHandle).getByTestId("Icon").getAnimations()).toHaveLength(1);
    // An error has no badge of its own, so the heading shows it, and the panel shows the server's reason.
    deliverChatStatus("error", "Codex exited with status 1 before the turn finished.");
    expect(await within(panel).findByRole("alert")).toHaveTextContent(
      "Codex exited with status 1 before the turn finished.",
    );
    await waitFor(() =>
      expect(
        within(header!)
          .getAllByText("codex · error")
          .some((element) => element.getBoundingClientRect().width > 1),
      ).toBe(true),
    );
    expect(within(header!).getByRole("status")).toHaveTextContent("codex · error");
    deliverChatStatus("idle");
    await within(header!).findByText("codex · idle");
    expect(within(panel).queryByText("Codex exited with status 1 before the turn finished.")).toBeNull();
    expect(within(moveHandle).getByTestId("OpenAILogo")).toBeVisible();
    // Switching harness to Claude Code shows the Claude logo in the header.
    await userEvent.click(canvas.getByRole("button", { name: "Close Conversation" }));
    const confirmDialog = await canvas.findByRole("alertdialog", { name: "Close Conversation?" });
    await userEvent.click(within(confirmDialog).getByRole("button", { name: "Close" }));
    await canvas.findByText("Agent Chat");
    await userEvent.click(within(header!).getByRole("button", { name: "Chat Settings" }));
    await chooseChatSetting(canvas, "Harness", "Claude Code");
    await userEvent.keyboard("{Escape}");
    expect(within(moveHandle).getByTestId("ClaudeLogo")).toBeVisible();
  },
};
