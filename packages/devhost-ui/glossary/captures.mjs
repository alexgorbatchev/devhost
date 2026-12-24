// How to photograph each entry of site/entries.js. `node refresh.mjs --help` lists the commands.
import { createServer } from "node:net";
import { moveEditorCursor, report, setup } from "./demo/setup.mjs";
import { now, repository, services } from "./demo/stack.mjs";

const devtools = (path) => `src/devtools/features/${path}`;
const shared = (path) => `src/devtools/shared/components/${path}`;
const pages = (path) => `src/statusPages/components/${path}`;
const testId = (name) => `[data-testid="${name}"]`;
const segment = (name) => `[data-devhost-instance-testid="${name}"]`;
const trigger = (name) => `${segment(name)}${testId("ToolbarPopover--trigger")}`;
const panel = (name) => `${segment(name)}${testId("ToolbarPopover--panel")}`;
const scene = (name, conversation) => `/?scene=${name}${conversation ? `&conversation=${conversation}` : ""}`;

const press = (name) => async (page) => {
  await page
    .getByRole("button", { name, exact: typeof name === "string" })
    .first()
    .click();
};
const openServices = async (page) => {
  await page.locator(trigger("ServiceStatusPanel--popover")).click();
};
const openWorktrees = async (page) => {
  await page.locator(trigger("WorktreeStatusPanel")).click();
  await page.getByText("Loading worktrees…").waitFor({ state: "hidden" });
};
const openChat = press("Chat");
/** Moves the pointer away from controls, which would show a tooltip. */
const leave = (page) => page.mouse.move(600, 4);
/** Opens chat on the conversation the page's address names. */
const openConversation = async (page) => {
  await openChat(page);
  await press("New Conversation")(page);
  await page.getByRole("button", { name: "Close Conversation" }).waitFor();
  await leave(page);
};
const openExpandedConversation = async (page) => {
  await openConversation(page);
  await press("Expand Chat")(page);
  await page.getByPlaceholder("Send a message...", { exact: true }).waitFor();
  await leave(page);
};
const send = (text) => async (page) => {
  await page.getByRole("textbox", { name: "Message input" }).fill(text);
  await press("Send Message")(page);
};
const pickTool = async (page, name) => {
  await page.getByRole("button", { name, exact: true }).click();
};
const selectButton = async (page) => {
  await openChat(page);
  await pickTool(page, "Select Elements");
  await page.locator("button.shop").hover();
};
const drag = async (page, from, to, steps = 1) => {
  await page.mouse.move(...from);
  await page.mouse.down();
  await page.mouse.move(...to, { steps });
  await page.mouse.up();
};
/** Reads the logs at the given height of the strip, which opens under the pointer. */
const pointAtLogs = async (page, x, y) => {
  await page.locator(testId("LogMinimap")).waitFor();
  await page.mouse.move(x, y - 1);
  await page.mouse.move(x, y);
};
/** How far a movement from one moment of a clip to another has come at the moment `t`, from 0 to 1. */
const progress = (t, from, to) => Math.min(Math.max((t - from) / (to - from), 0), 1);
/** Moves the pointer to a point between two others. */
const moveBetween = (page, [x, y], [toX, toY], share) => page.mouse.move(x + (toX - x) * share, y + (toY - y) * share);
/** Shows the running CSS transitions, those inside the devtools included, `ms` after their start. */
const stepTransitions = (page, ms) =>
  page.evaluate(async (ms) => {
    const drawn = async () => {
      for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame);
    };
    await drawn(); // A transition the last input caused starts with one of the next frames.
    const roots = [document, ...[...document.querySelectorAll("*")].flatMap(({ shadowRoot }) => shadowRoot ?? [])];
    for (const animation of new Set(roots.flatMap((root) => root.getAnimations()))) {
      if (!(animation instanceof CSSTransition)) continue;
      animation.pause();
      const { endTime } = animation.effect.getComputedTiming();
      if (ms < endTime) animation.currentTime = ms;
      else animation.finish();
    }
    await drawn(); // The log strip redraws its strokes after its width changed.
  }, ms);
/** Lets later transitions stand almost still, so that a slow frame can't end one before `stepTransitions` sees it. */
const holdTransitions = async (page) => {
  await stepTransitions(page, Infinity);
  const session = await page.context().newCDPSession(page);
  await session.send("Animation.enable");
  await session.send("Animation.setPlaybackRate", { playbackRate: 0.001 });
};
/** A box around the sale button, an arrow at it, and a line below the heading. */
const drawShapes = async (page) => {
  await openChat(page);
  await pickTool(page, "Box");
  await drag(page, [108, 232], [278, 298]);
  await pickTool(page, "Arrow");
  await drag(page, [430, 200], [290, 262]);
  await pickTool(page, "Line");
  await drag(page, [120, 172], [330, 172]);
};
/** The sale button, marked as an element, and an arrow at it. */
const addPageContext = async (page) => {
  await selectButton(page);
  await page.locator("button.shop").click();
  await pickTool(page, "Arrow");
  await drag(page, [420, 200], [280, 262]);
};
const shareTab = async (page) => {
  await press("Share Tab")(page);
  await page.getByRole("button", { name: "Include Tab Snapshot" }).waitFor();
};
const editManifest = async (page, text) => {
  await press("Config")(page);
  const editor = page.locator(`${testId("ConfigEditorPanel--editor")} .cm-content`);
  await editor.getByText('host = "fernhill"').first().click();
  await page.keyboard.press("End");
  await page.keyboard.type(text);
};
const row = (name) => `${testId("ServiceRows--service")}:has-text("${name}")`;
const chat = testId("AgentChatPanel");
const servicesPanel = panel("ServiceStatusPanel--popover");
const worktreesPanel = panel("WorktreeStatusPanel");

// Low enough for the page's heading to show behind the toolbar.
const low = { width: 1280, height: 288 };

// Every run gets a port of its own, so that runs in several checkouts don't photograph each other.
const port = await new Promise((resolve, reject) => {
  const server = createServer();
  server.on("error", reject).listen(0, "127.0.0.1", () => {
    const { port } = server.address();
    server.close(() => resolve(port));
  });
});

const serviceStatus = devtools("serviceStatusPanel/components/ServiceStatusPanel.tsx");
const worktreePicker = devtools("serviceStatusPanel/components/WorktreePicker.tsx");
const minimap = devtools("minimap/components/LogMinimap.tsx");
const chatPanel = devtools("agentChat/components/AgentChatPanel.tsx");
const configEditor = devtools("configEditor/components/ConfigEditorPanel.tsx");
const recoveryPage = pages("RecoveryPage.tsx");

/**
 * The toolbar widens as its data arrives, and the browser fixes where its letters fall somewhere on
 * the way. A layer made after it has settled draws them in the same place every time.
 */
const redraw = async (page) => {
  await page.evaluate(() => document.fonts.ready);
  const toolbars = page.locator(testId("DevtoolsToolbar--bar"));
  await toolbars.evaluateAll(async (bars) => {
    const place = () => JSON.stringify(bars.map((bar) => bar.getBoundingClientRect()));
    for (let last; last !== place(); await new Promise((resolve) => setTimeout(resolve, 300))) last = place();
    for (const bar of bars) bar.style.willChange = "transform";
    // Clips take their first picture at once, so have the layer drawn by then.
    for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame);
  });
};
/** The name in the toolbar can keep its letters where an earlier layout had them, until its boxes are made anew. */
const rebuildToolbar = async (page) => {
  await page.locator(testId("ResourceUsagePanel--readout")).last().waitFor();
  await page.locator(testId("DevtoolsToolbar--bar")).evaluate(async (bar) => {
    for (const display of ["none", ""]) {
      bar.style.display = display;
      for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame);
    }
  });
};
const drawAfresh = (captures) => {
  const change = ([code, capture]) => {
    const prepare = async (page) => {
      await capture.prepare?.(page);
      await page.locator(capture.target).waitFor();
      await redraw(page);
    };
    return [code, { ...capture, prepare }];
  };
  return Object.fromEntries(Object.entries(captures).map(change));
};

// Windows narrower than 768 pixels get the phone layout with larger controls. The entries show the desktop one.
const captures = drawAfresh({
  T01: {
    source: shared("DevtoolsToolbar.tsx"),
    target: testId("DevtoolsToolbar--bar"),
    path: scene("editor"),
    viewport: { width: 960, height: 576 },
    spotlight: true,
  },
  T02: {
    source: shared("DevtoolsToolbar.tsx#<button"),
    target: testId("DevtoolsToolbar--collapse"),
    viewport: low,
    spotlight: true,
  },
  T03: {
    source: [
      shared("DevtoolsToolbar.tsx#{isCollapsed ? ("),
      "src/devtools/components/App.tsx#function StackHealthIndicator(",
      "src/devtools/components/App.tsx#const stackHealthDotClassNames",
    ],
    target: testId("DevtoolsToolbar--bar"),
    prepare: (page) => page.locator(testId("DevtoolsToolbar--collapse")).click(),
    viewport: low,
    spotlight: true,
    // The two letters of the mark fall up to a pixel apart from run to run.
    tolerance: 0.0005,
  },
  T04: {
    source: [
      `${serviceStatus}#triggerContent={`,
      `${serviceStatus}#const serviceDotClassNames`,
      `${serviceStatus}#function ServiceStatusDot(`,
    ],
    target: testId("ServiceStatusPanel"),
    viewport: low,
    spotlight: true,
  },
  T05: {
    source: [
      `${serviceStatus}#<Badge aria-hidden="true" variant="warning">`,
      `${serviceStatus}#title="Restart changed services"`,
    ],
    path: scene("changed"),
    target: `${trigger("ServiceStatusPanel--popover")} [data-slot="badge"]`,
    viewport: low,
    spotlight: true,
  },
  T06: {
    source: [
      devtools("serviceStatusPanel/components/WorktreeStatusPanel.tsx#triggerContent={"),
      devtools("serviceStatusPanel/components/WorktreeStatusPanel.tsx#const currentCheckouts"),
    ],
    target: trigger("WorktreeStatusPanel"),
    viewport: low,
    spotlight: true,
  },
  T07: {
    source: devtools("resourceUsage/components/ResourceUsagePanel.tsx"),
    target: segment("ResourceUsagePanel"),
    viewport: low,
    spotlight: true,
  },
  T08: {
    source: devtools("configEditor/components/ConfigEditorButton.tsx"),
    path: scene("editor"),
    target: segment("ConfigEditorButton"),
    viewport: low,
    spotlight: true,
  },
  T09: {
    source: devtools("externalDevtoolsPanel/components/ExternalDevtoolsPanel.tsx"),
    target: segment("ExternalDevtoolsPanel"),
    viewport: low,
    spotlight: true,
  },
  T10: {
    source: devtools("runningAgents/components/RunningAgentsPanel.tsx"),
    path: scene("agents"),
    target: panel("RunningAgentsPanel"),
    prepare: (page) => page.locator(trigger("RunningAgentsPanel")).click(),
    spotlight: true,
  },
  T11: {
    source: devtools("reloadHold/components/ReloadHoldToggle.tsx"),
    target: segment("ReloadHoldToggle"),
    viewport: low,
    spotlight: true,
  },
  T12: {
    source: 'src/devtools/components/App.tsx#<ToolbarSegment ariaLabel="Chat">',
    target: 'button:text-is("Chat")',
    viewport: low,
    spotlight: true,
  },

  N01: {
    source: devtools("reloadHold/components/ReloadBlockedNotice.tsx"),
    target: testId("ReloadBlockedNotice"),
    prepare: async (page) => {
      await page.locator(segment("ReloadHoldToggle")).waitFor();
      await page.evaluate(() => location.reload());
    },
    spotlight: true,
  },
  N02: {
    source: devtools("hotReloadNotice/components/HotReloadNotice.tsx"),
    path: "/?client=webpack",
    target: testId("HotReloadNotice"),
    spotlight: true,
  },
  N03: {
    source: devtools("configEditor/components/ConfigRejectionNotice.tsx"),
    path: scene("rejected"),
    target: testId("ConfigRejectionNotice"),
    spotlight: true,
  },

  S01: {
    source: [`${serviceStatus}#export function ServiceStatusPanel(`, `${serviceStatus}#function ServiceLists(`],
    target: servicesPanel,
    prepare: openServices,
    spotlight: true,
  },
  S02: {
    source: [`${serviceStatus}#function ServiceRows({`, `${serviceStatus}#function ServiceStatusDot(`],
    target: row("api"),
    prepare: openServices,
    spotlight: true,
  },
  S03: {
    source: [`${serviceStatus}#{repositories.map((repository) => {`, `${serviceStatus}#function ServiceLists(`],
    target: 'section[aria-label="fernhill repository"]',
    prepare: openServices,
    spotlight: true,
  },
  S04: {
    source: [`${serviceStatus}#function ServiceRows({`, `${serviceStatus}#const serviceDotClassNames`],
    path: scene("failed"),
    target: row("worker"),
    prepare: openServices,
    spotlight: true,
  },
  S05: {
    source: [`${serviceStatus}#function ServiceRows({`, `${serviceStatus}#const serviceDotClassNames`],
    path: scene("changed"),
    target: row("api"),
    prepare: openServices,
    spotlight: true,
  },
  S06: {
    source: [`${serviceStatus}#function ServiceRows({`, `${serviceStatus}#const serviceDotClassNames`],
    target: row("api"),
    prepare: openServices,
    seconds: 4,
    poster: 0.5,
    act: async (page) => {
      const change = (more) =>
        report(page, {
          services: services.map((service) => (service.name === "api" ? { ...service, ...more } : service)),
        });
      await page.waitForTimeout(700);
      change({ restarting: true });
      await page.waitForTimeout(2300);
      change({});
    },
  },
  S07: {
    source: `${serviceStatus}#{service.managed ? null : <Badge`,
    target: `${row("database")} [title^="Not managed"]`,
    prepare: openServices,
    spotlight: true,
  },
  S08: {
    source: shared("RestartStackButton.tsx"),
    path: scene("changed"),
    target: testId("RestartStackButton"),
    prepare: openServices,
    spotlight: true,
  },
  S09: {
    source: `${serviceStatus}#headerEndEnhancer={`,
    path: scene("partial"),
    target: 'button:has-text("Stopped services")',
    prepare: openServices,
    spotlight: true,
  },
  S10: {
    source: devtools("serviceStatusPanel/components/StoppedServices.tsx"),
    path: scene("partial"),
    target: servicesPanel,
    prepare: async (page) => {
      await openServices(page);
      await press(/^Stopped services/)(page);
    },
    spotlight: true,
  },
  S11: {
    source: [
      devtools("serviceStatusPanel/components/ServiceCrashOverlay.tsx"),
      devtools("serviceStatusPanel/components/ServiceCrashLog.tsx"),
    ],
    path: scene("crashed"),
    target: testId("ServiceCrashOverlay"),
    viewport: { width: 800, height: 480 },
    padding: 0,
  },

  W01: {
    source: [
      `${worktreePicker}#export function WorktreePicker({`,
      devtools("serviceStatusPanel/components/WorktreeStatusPanel.tsx#<ToolbarPopover"),
    ],
    target: worktreesPanel,
    prepare: openWorktrees,
    spotlight: true,
  },
  W02: {
    source: `${worktreePicker}#<label className="flex min-w-0`,
    target: `${testId("WorktreePicker")} fieldset > div:has-text("configured")`,
    prepare: openWorktrees,
    spotlight: true,
  },
  W03: {
    source: `${worktreePicker}#{!entry.available ? (`,
    target: panel("WorktreePicker--unavailable"),
    prepare: async (page) => {
      await openWorktrees(page);
      await page.locator(trigger("WorktreePicker--unavailable")).click();
    },
    spotlight: true,
  },
  W04: {
    source: `${worktreePicker}#{isLoading || isBusy ? (`,
    target: worktreesPanel,
    prepare: async (page) => {
      await rebuildToolbar(page);
      await openWorktrees(page);
    },
    seconds: 4,
    poster: 0.5,
    act: async (page) => {
      await page.waitForTimeout(500);
      await page.getByRole("radio", { name: /^checkout-redesign/ }).check();
      await page.waitForTimeout(500);
      report(page, { repositories: [{ ...repository, switching: true }] });
      await page.waitForTimeout(2200);
    },
  },
  W05: {
    source: [
      `${worktreePicker}#{repository.error !== undefined || errorMessage !== null ? (`,
      `${worktreePicker}#<footer className="flex flex-col`,
    ],
    path: scene("worktreeError"),
    target: worktreesPanel,
    prepare: openWorktrees,
    spotlight: true,
  },

  L01: {
    source: [`${minimap}#<aside`, `${minimap}#const renderCanvas = (): void => {`],
    target: testId("LogMinimap"),
    padding: 0,
    viewport: low,
    spotlight: true,
  },
  L02: {
    source: `${minimap}#{props.isHovered && previewLayout !== null`,
    target: testId("LogMinimap--preview"),
    viewport: { width: 780, height: 480 },
    prepare: (page) => pointAtLogs(page, 772, 380),
    spotlight: true,
  },
  L03: {
    source: `${minimap}#{previewRows.map((row: IVisibleLogRow`,
    target: `${testId("LogMinimap--preview")} li:has-text("payment provider") >> nth=0`,
    viewport: { width: 780, height: 480 },
    prepare: (page) => pointAtLogs(page, 772, 380),
    spotlight: true,
  },
  L04: {
    source: `${minimap}#<aside`,
    target: testId("LogMinimap"),
    viewport: { width: 780, height: 468 },
    prepare: async (page) => {
      await page.locator(testId("LogMinimap")).waitFor();
      await rebuildToolbar(page);
      await holdTransitions(page);
    },
    seconds: 5,
    poster: 0.6,
    frame: async (page, t) => {
      const [enter, leave] = [0.1, 0.9];
      if (t < enter) return;
      if (t < leave) await moveBetween(page, [772, 170], [772, 400], progress(t, 0.25, 0.75));
      else await page.mouse.move(300, 60);
      await stepTransitions(page, (t - (t < leave ? enter : leave)) * 5000);
    },
  },

  C01: {
    source: [`${chatPanel}#<aside`, devtools("agentChat/components/CompactChat.tsx")],
    target: chat,
    path: scene("", "finished"),
    prepare: openConversation,
    spotlight: true,
  },
  C02: {
    source: `${chatPanel}#<header`,
    target: `${chat} header >> nth=0`,
    path: scene("", "finished"),
    prepare: openConversation,
    spotlight: true,
  },
  C03: {
    source: devtools("agentChat/components/CompactChat.tsx#<ComposerPrimitive.Root"),
    target: `${testId("CompactChat")} form`,
    prepare: async (page) => {
      await openConversation(page);
      await page.getByRole("textbox", { name: "Message input" }).fill("Make the prices easier to read");
    },
    spotlight: true,
  },
  C04: {
    source: devtools("agentChat/components/ChatComposerActions.tsx"),
    target: testId("ChatComposerActions"),
    prepare: openConversation,
    spotlight: true,
  },
  C05: {
    source: `${chatPanel}#<aside`,
    target: chat,
    path: scene("", "finished"),
    prepare: openExpandedConversation,
    viewport: { width: 1000, height: 600 },
    padding: 0,
    spotlight: true,
  },
  C06: {
    source: devtools("agentChat/groupSequentialToolCalls.ts"),
    target: `${testId("AgentChatBody")} [data-slot="tool-group-root"]`,
    path: scene("", "finished"),
    prepare: async (page) => {
      await openExpandedConversation(page);
      await press(/tool call/)(page);
      await leave(page);
    },
    spotlight: true,
  },
  C07: {
    source: devtools("agentChat/components/ChatSettings.tsx"),
    target: '[role="dialog"]',
    prepare: async (page) => {
      await openChat(page);
      await press("Chat Settings")(page);
    },
  },
  C08: {
    source: devtools("agentChat/components/ChatTargetToggle.tsx"),
    path: scene("devhost"),
    target: '[aria-label="Chat Directory"]',
    prepare: openChat,
    spotlight: true,
  },
  C09: {
    source: devtools("agentChat/components/ChatDeliveryStatus.tsx"),
    path: "/?conversation=working&delivery=queued",
    target: testId("ChatDeliveryStatus"),
    prepare: async (page) => {
      await openConversation(page);
      await send("Check the cart page as well.")(page);
    },
    spotlight: true,
  },
  C10: {
    source: devtools("agentChat/components/ChatApprovalRequest.tsx"),
    path: scene("", "approval"),
    target: testId("ChatApprovalRequest"),
    // Tall enough for the whole request, which scrolls inside a share of the chat's height.
    viewport: { width: 1280, height: 1300 },
    prepare: openExpandedConversation,
    spotlight: true,
  },
  C11: {
    source: [
      devtools("agentChat/questions/components/ChatQuestionRequest.tsx"),
      devtools("agentChat/questions/components/ChatQuestionField.tsx"),
    ],
    path: scene("", "question"),
    target: testId("ApprovalRequests"),
    prepare: openExpandedConversation,
    spotlight: true,
  },
  C12: {
    source: devtools("agentChat/components/ChatDecisionPrompt.tsx"),
    path: scene("agents"),
    target: testId("ChatDecisionPrompt"),
    prepare: async (page) => {
      await openChat(page);
      await send("Make the prices easier to read")(page);
    },
    spotlight: true,
  },
  C13: {
    source: devtools("agentChat/components/ChatUserText.tsx"),
    path: scene("", "finished"),
    target: `div:has(> ${testId("ChatUserText")})`,
    prepare: openExpandedConversation,
    spotlight: true,
  },
  C14: {
    source: `${chatPanel}#<div className="flex flex-col gap-2 p-2 empty:hidden">`,
    path: scene("", "failed"),
    target: `${chat} [role="alert"]`,
    prepare: openConversation,
    spotlight: true,
  },
  C15: {
    source: devtools("agentChat/hooks/useChatPanelPlacement.ts"),
    path: scene("", "finished"),
    target: "body",
    viewport: { width: 1000, height: 600 },
    prepare: openConversation,
    padding: 0,
    seconds: 4,
    poster: 0.9,
    frame: async (page, t) => {
      const [from, to] = [
        [690, 330],
        [310, 150],
      ];
      if (t === 0) {
        await page.mouse.move(...from);
        await page.mouse.down();
      }
      await moveBetween(page, from, to, progress(t, 0.15, 0.75));
      if (t >= 0.8) await page.mouse.up();
    },
  },
  C16: {
    source: devtools('agentChat/components/CompactChat.tsx#case "group-reasoning": {'),
    path: scene("", "finished"),
    target: `${chat} [data-slot="reasoning-root"]`,
    prepare: openExpandedConversation,
    spotlight: true,
  },

  A01: {
    source: devtools("agentChat/components/PageAnnotationToolbar.tsx"),
    target: '[aria-label="Page Annotation Tools"]',
    prepare: openChat,
    spotlight: true,
  },
  A02: {
    source: devtools("annotationComposer/components/AnnotationSelectionHint.tsx"),
    target: testId("AnnotationSelectionHint"),
    prepare: selectButton,
    spotlight: true,
  },
  A03: {
    source: [devtools("annotationComposer/components/AnnotationSelectionOverlay.tsx"), shared("HighlightOverlay.tsx")],
    target: "button.shop",
    prepare: selectButton,
    padding: 40,
  },
  A04: {
    source: [devtools("annotationComposer/components/AnnotationSelectionOverlay.tsx"), shared("HighlightOverlay.tsx")],
    target: "button.shop",
    prepare: async (page) => {
      await selectButton(page);
      await page.locator("button.shop").click();
      await page.mouse.move(900, 60);
    },
    padding: 40,
  },
  A05: {
    source: devtools("visualAnnotations/components/AnnotationCanvas.tsx"),
    target: "button.shop",
    prepare: drawShapes,
  },
  A06: {
    source: devtools("agentChat/components/PageContextList.tsx"),
    target: testId("PageContextList"),
    prepare: addPageContext,
    spotlight: true,
  },
  A07: {
    source: devtools("agentChat/components/TabShareActions.tsx"),
    target: testId("TabShareActions"),
    prepare: async (page) => {
      await openChat(page);
      await shareTab(page);
      await page.mouse.move(400, 300);
    },
    spotlight: true,
  },
  A08: {
    source: [
      devtools("visualAnnotations/components/ScreenshotShareDialog.tsx"),
      devtools("visualAnnotations/components/ScreenshotCropEditor.tsx"),
    ],
    target: '[role="dialog"]',
    viewport: { width: 1000, height: 600 },
    prepare: async (page) => {
      await openChat(page);
      await shareTab(page);
      await send("Make the prices easier to read")(page);
      const preview = await page.locator(testId("ScreenshotCropEditor")).boundingBox();
      const { x, y, width, height } = preview;
      await drag(page, [x + width * 0.25, y + height * 0.5], [x + width * 0.7, y + height * 0.9], 4);
    },
    padding: 0,
  },
  A09: {
    source: devtools("visualAnnotations/components/AnnotationCanvas.tsx"),
    target: "button.shop",
    padding: 60,
    prepare: async (page) => {
      await openChat(page);
      await pickTool(page, "Arrow");
      await page.mouse.move(430, 170);
      await holdTransitions(page);
    },
    seconds: 3,
    poster: 0.9,
    frame: async (page, t) => {
      if (t === 0) await page.mouse.down();
      await moveBetween(page, [430, 170], [280, 262], progress(t, 0.15, 0.65));
      if (t < 0.7) return;
      await page.mouse.up();
      await stepTransitions(page, (t - 0.7) * 3000);
    },
  },

  E01: {
    source: `${configEditor}#export function ConfigEditorPanel(`,
    path: scene("editor"),
    target: testId("ConfigEditorPanel--content"),
    viewport: { width: 780, height: 468 },
    prepare: press("Config"),
    padding: 0,
  },
  E02: {
    source: [devtools("configEditor/readConfigDiagnostics.ts"), devtools("configEditor/createConfigEditorView.ts")],
    path: scene("editor"),
    target: `${testId("ConfigEditorPanel--editor")} .cm-lintRange-error >> nth=0`,
    viewport: { width: 1000, height: 600 },
    prepare: async (page) => {
      await press("Config")(page);
      const editor = page.locator(`${testId("ConfigEditorPanel--editor")} .cm-content`);
      await editor.getByText('port = "auto"').first().click();
      await page.keyboard.press("Home");
      await page.keyboard.press("Shift+End");
      await page.keyboard.type('port = "4100"');
      // The editor waits for a pause in typing, and then in pointing, which a stopped clock never reaches.
      await page.clock.setFixedTime(now.getTime() + 60_000);
      await page.locator(".cm-lintRange-error").first().hover();
      await page.clock.setFixedTime(now.getTime() + 120_000);
      await page.locator(".cm-tooltip-lint").waitFor();
    },
  },
  E03: {
    source: [devtools("configEditor/readConfigCompletions.ts"), devtools("configEditor/createConfigEditorView.ts")],
    path: scene("editor"),
    target: ".cm-tooltip-autocomplete",
    viewport: { width: 1000, height: 600 },
    prepare: async (page) => {
      await editManifest(page, "\nc");
      await page.keyboard.press("Control+Space");
    },
    spotlight: true,
  },
  E04: {
    source: `${configEditor}#case "conflict":`,
    path: scene("editor"),
    target: testId("ConfigEditorNotice"),
    viewport: { width: 780, height: 468 },
    prepare: async (page) => {
      await editManifest(page, "\nalwaysStart = true");
      await press("Save")(page);
    },
    spotlight: true,
  },
  E05: {
    source: devtools("componentSourceNavigation/components/ComponentSourceMenu.tsx"),
    target: testId("ComponentSourceMenu"),
    prepare: async (page) => {
      await page.locator("button.shop").click({ button: "right", modifiers: ["Alt"] });
    },
    spotlight: true,
  },
  E06: {
    source: [
      devtools("reactHighlight/reactHighlightOverlay.ts#const reactHighlightOverlayClassName"),
      devtools("reactHighlight/reactHighlightOverlay.ts#export async function highlightReactElements"),
    ],
    target: "button.shop",
    padding: 40,
    prepare: async (page) => {
      await page.locator("button.shop").waitFor();
      const highlighted = page.locator("[data-devhost-react-highlight-overlay]");
      await page.waitForTimeout(500);
      moveEditorCursor(page, { kind: "cursor", locator: "src/Shop.tsx:31:7", projectRoot: "/projects/fernhill" });
      await highlighted.waitFor();
    },
  },

  P01: {
    source: [`${recoveryPage}#export function RecoveryPage(`, pages("StatusFrame.tsx")],
    path: "/pages/starting",
    target: "main",
    viewport: { width: 780, height: 468 },
  },
  P02: {
    source: [`${recoveryPage}#export function RecoveryPage(`, pages("StatusFrame.tsx")],
    path: "/pages/exited",
    target: "main",
    viewport: { width: 800, height: 480 },
  },
  P03: {
    source: [pages("RecoveryLogs.tsx"), pages("LogScrollArea.tsx")],
    path: "/pages/exited",
    target: testId("LogScrollArea"),
    viewport: { width: 780, height: 900 },
    spotlight: true,
  },
  P04: {
    source: pages("RecoveryRepository.tsx"),
    path: "/pages/worktrees",
    target: testId("RecoveryRepository"),
    viewport: { width: 780, height: 1100 },
    spotlight: true,
  },
  P05: {
    source: [pages('StatusPage.tsx#{data.kind === "not-found" && ('), pages("StatusFrame.tsx")],
    path: "/pages/not-found",
    target: "main",
    viewport: { width: 780, height: 468 },
  },
  P06: {
    source: pages("StatusFrame.tsx"),
    path: "/pages/unavailable",
    target: "main",
    viewport: { width: 780, height: 468 },
  },
  P07: {
    source: pages("StackDirectoryPage.tsx#<header className="),
    path: "/pages/stacks",
    target: "main > header",
    viewport: { width: 860, height: 516 },
    spotlight: true,
  },
  P08: {
    source: [pages("StackDirectoryCard.tsx#<CardHeader>"), pages("StackDirectoryCard.tsx#<Table layout=")],
    path: "/pages/stacks",
    target: `${testId("StackDirectoryCard")} >> nth=0`,
    viewport: { width: 780, height: 1100 },
    spotlight: true,
  },
  P09: {
    source: pages("StackDirectoryCard.tsx#<CardFooter>"),
    path: "/pages/stacks",
    target: '[data-slot="card-footer"] >> nth=0',
    viewport: { width: 780, height: 1100 },
    prepare: async (page) => {
      await page.locator(testId("StackDirectoryCard--configuration-toggle")).first().click();
      await page.locator(testId("StackDirectoryCard--file-toggle")).click();
    },
    spotlight: true,
  },
  P10: {
    source: pages("StackDirectoryCard.tsx#{stack.error && ("),
    path: "/pages/stacks",
    target: `${testId("StackDirectoryCard")} >> nth=1`,
    viewport: { width: 780, height: 1100 },
    spotlight: true,
  },
  P11: {
    source: pages("StackDirectoryPage.tsx#<Empty>"),
    path: "/pages/no-stacks",
    target: "main",
    viewport: { width: 780, height: 468 },
  },
  P12: {
    source: pages("FilePage.tsx#<section className="),
    path: "/pages/directory",
    target: "main",
    viewport: { width: 780, height: 468 },
  },
  P13: {
    source: pages("FileBreadcrumbs.tsx"),
    path: "/pages/markdown",
    target: testId("FileBreadcrumbs"),
    viewport: { width: 780, height: 700 },
    spotlight: true,
  },
  P14: {
    source: pages("FilePage.tsx#<article className="),
    path: "/pages/markdown",
    target: ".markdown-body",
    viewport: { width: 780, height: 700 },
  },
  P15: {
    source: "src/statusPages/renderFrontMatter.ts",
    path: "/pages/markdown",
    target: "#rendered table >> nth=0",
    viewport: { width: 780, height: 700 },
    spotlight: true,
  },
  P16: {
    source: [pages("FilePage.tsx#<Button id="), "src/statusPages/hooks/useMarkdownSource.ts"],
    path: "/pages/markdown",
    target: "#toggle-source",
    viewport: { width: 780, height: 700 },
    prepare: (page) => page.locator("#toggle-source").click(),
    spotlight: true,
  },
  P17: {
    source: pages("AgentActivityPage.tsx#export function AgentActivityPage("),
    path: "/pages/activity",
    target: "body",
    viewport: { width: 900, height: 540 },
    padding: 0,
  },
  P18: {
    source: pages("AgentActivityPage.tsx#<SidebarMenu>"),
    path: "/pages/activity",
    target: '[data-sidebar="menu"]',
    viewport: { width: 900, height: 540 },
    spotlight: true,
  },
  P19: {
    source: pages("AgentActivityPage.tsx#function ActivityToolCall({"),
    path: "/pages/activity",
    target: testId("ActivityToolCall"),
    viewport: { width: 900, height: 540 },
    spotlight: true,
    prepare: async (page) => {
      await press(/tool call/)(page);
      await page
        .locator(`${testId("ActivityToolCall")} button`)
        .first()
        .click();
    },
  },
});

/** A window for the Screens tab, photographed once every part on it shows. */
const screen = (parts, { prepare, ...more } = {}) => ({
  ...more,
  parts,
  prepare: async (page) => {
    await prepare?.(page);
    for (const code of parts) await page.locator(captures[code].target).first().waitFor();
    await redraw(page);
  },
});
const page = (name, parts, more) =>
  screen(parts, { path: `/pages/${name}`, viewport: { width: 1000, height: 640 }, ...more });

const screens = {
  Toolbar: screen(["T01", "T02", "T04", "T06", "T07", "T08", "T09", "T11", "T12", "L01"], { path: scene("editor") }),
  Notices: screen(["N01", "N02", "N03"], {
    path: "/?scene=rejected&client=webpack",
    prepare: captures.N01.prepare,
  }),
  Services: screen(["S01", "S02", "S03", "S07", "S08"], { prepare: openServices }),
  "Changed services": screen(["T05", "S05"], { path: scene("changed"), prepare: openServices }),
  "Failed service": screen(["S04"], { path: scene("failed"), prepare: openServices }),
  "Partly started stack": screen(["S09"], { path: scene("partial"), prepare: openServices }),
  "Stopped services": screen(["S10"], { path: scene("partial"), prepare: captures.S10.prepare }),
  "Service exited": screen(["S11"], { path: scene("crashed") }),
  Worktrees: screen(["W01", "W02", "W03"], { prepare: captures.W03.prepare }),
  "Failed switch": screen(["W05"], { path: scene("worktreeError"), prepare: openWorktrees }),
  Logs: screen(["L01", "L02", "L03"], { prepare: (page) => pointAtLogs(page, 1272, 640) }),
  "Running agents": screen(["T10"], { path: scene("agents"), prepare: captures.T10.prepare }),
  Chat: screen(["C01", "C02", "C03", "C04", "A01"], { path: scene("", "finished"), prepare: openConversation }),
  "Expanded chat": screen(["C05", "C06", "C13", "C16"], {
    path: scene("", "finished"),
    prepare: captures.C06.prepare,
  }),
  "Chat settings": screen(["C07"], { prepare: captures.C07.prepare }),
  Approval: screen(["C10"], {
    path: scene("", "approval"),
    viewport: captures.C10.viewport,
    prepare: openExpandedConversation,
  }),
  "Agent questions": screen(["C11"], { path: scene("", "question"), prepare: openExpandedConversation }),
  "Another agent": screen(["C12"], { path: scene("agents"), prepare: captures.C12.prepare }),
  "Selecting elements": screen(["A01", "A02", "A03"], { prepare: selectButton }),
  "Page context": screen(["A04", "A06", "A07"], {
    prepare: async (page) => {
      await addPageContext(page);
      await shareTab(page);
      await page.mouse.move(400, 300);
    },
  }),
  "Share screenshot": screen(["A08"], { prepare: captures.A08.prepare }),
  "Config editor": screen(["E01", "E02"], { path: scene("editor"), prepare: captures.E02.prepare }),
  "Component menu": screen(["E05"], { prepare: captures.E05.prepare }),
  "Starting page": page("starting", ["P01"]),
  "Recovery page": page("exited", ["P02", "P03"]),
  "Recovery with worktrees": page("worktrees", ["P04"], { viewport: { width: 1000, height: 1000 } }),
  "Unknown address": page("not-found", ["P05"]),
  "Unavailable page": page("unavailable", ["P06"]),
  "Stack directory": page("stacks", ["P07", "P08", "P10"], { viewport: { width: 1000, height: 800 } }),
  "Stack configuration": page("stacks", ["P09"], { viewport: captures.P09.viewport, prepare: captures.P09.prepare }),
  "Empty stack directory": page("no-stacks", ["P11"]),
  "Directory listing": page("directory", ["P12", "P13"]),
  "Markdown page": page("markdown", ["P13", "P14", "P15", "P16"]),
  "Agent activity": page("activity", ["P17", "P18", "P19"], { prepare: captures.P19.prepare }),
};

export default {
  url: `http://127.0.0.1:${port}`,
  serve: ["bun", "glossary/demo/serve.mjs", String(port)],
  root: new URL("..", import.meta.url),
  scale: 2,
  setup,
  // The first draws the toolbar and everything it opens, the second the pages.
  shared: ["src/devtools/shared/devtools.css", "src/statusPages/statusPages.css", "../design/tokens.css"],

  // A dark toolbar stands out from the light page it lies on.
  context: { colorScheme: "dark" },
  launch: {
    channel: "chromium",
    args: [
      // Lets a page share itself without the browser's own picker.
      "--auto-select-tab-capture-source-by-title=Fernhill",
      "--disable-gpu",
      // Text at a fraction of a pixel is otherwise smoothed differently from run to run.
      "--disable-font-subpixel-positioning",
      "--disable-partial-raster",
    ],
  },

  captures,
  screens,
};
