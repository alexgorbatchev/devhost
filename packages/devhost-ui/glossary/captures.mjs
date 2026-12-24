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
  page.evaluate((ms) => {
    const roots = [document, ...[...document.querySelectorAll("*")].flatMap(({ shadowRoot }) => shadowRoot ?? [])];
    for (const animation of new Set(roots.flatMap((root) => root.getAnimations()))) {
      if (!(animation instanceof CSSTransition)) continue;
      animation.pause();
      const { endTime } = animation.effect.getComputedTiming();
      if (ms < endTime) animation.currentTime = ms;
      else animation.finish();
    }
  }, ms);
/** An arrow at the sale button and a box around the first plants. */
const drawShapes = async (page) => {
  await openChat(page);
  await pickTool(page, "Arrow");
  await drag(page, [420, 170], [196, 246]);
  await pickTool(page, "Box");
  await drag(page, [20, 304], [502, 536]);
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
  await toolbars.evaluateAll((bars) => bars.forEach((bar) => (bar.style.willChange = "transform")));
};
const drawAfresh = (captures) => {
  const change = ([code, capture]) => {
    const prepare = async (page) => {
      await capture.prepare?.(page);
      await page.locator(capture.target).waitFor();
      await redraw(page);
    };
    return [code, capture.seconds ? capture : { ...capture, prepare }];
  };
  return Object.fromEntries(Object.entries(captures).map(change));
};

// Windows narrower than 768 pixels get the phone layout with larger controls. The entries show the desktop one.
export default {
  url: `http://127.0.0.1:${port}`,
  serve: ["bun", "glossary/demo/serve.mjs", String(port)],
  root: new URL("..", import.meta.url),
  scale: 2,
  setup,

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

  captures: drawAfresh({
    T01: {
      source: shared("DevtoolsToolbar.tsx"),
      target: testId("DevtoolsToolbar--bar"),
      path: scene("editor"),
      viewport: { width: 960, height: 576 },
    },
    T02: {
      source: shared("DevtoolsToolbar.tsx"),
      target: testId("DevtoolsToolbar--collapse"),
      viewport: low,
      spotlight: true,
    },
    T03: {
      source: [shared("DevtoolsToolbar.tsx"), "src/devtools/components/App.tsx"],
      target: testId("DevtoolsToolbar--bar"),
      prepare: (page) => page.locator(testId("DevtoolsToolbar--collapse")).click(),
      viewport: low,
      spotlight: true,
      // The two letters of the mark fall up to a pixel apart from run to run.
      tolerance: 0.0005,
    },
    T04: { source: serviceStatus, target: testId("ServiceStatusPanel"), viewport: low, spotlight: true },
    T05: {
      source: serviceStatus,
      path: scene("changed"),
      target: testId("ServiceStatusPanel"),
      viewport: low,
      spotlight: true,
    },
    T06: {
      source: devtools("serviceStatusPanel/components/WorktreeStatusPanel.tsx"),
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
    },
    T11: {
      source: devtools("reloadHold/components/ReloadHoldToggle.tsx"),
      target: segment("ReloadHoldToggle"),
      viewport: low,
      spotlight: true,
    },
    T12: {
      source: "src/devtools/components/App.tsx",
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
    },
    N02: {
      source: devtools("hotReloadNotice/components/HotReloadNotice.tsx"),
      path: "/?client=webpack",
      target: testId("HotReloadNotice"),
    },
    N03: {
      source: devtools("configEditor/components/ConfigRejectionNotice.tsx"),
      path: scene("rejected"),
      target: testId("ConfigRejectionNotice"),
    },

    S01: { source: serviceStatus, target: servicesPanel, prepare: openServices },
    S02: { source: serviceStatus, target: row("api"), prepare: openServices, spotlight: true },
    S03: {
      source: serviceStatus,
      target: 'section[aria-label="fernhill repository"]',
      prepare: openServices,
      spotlight: true,
    },
    S04: {
      source: serviceStatus,
      path: scene("failed"),
      target: row("worker"),
      prepare: openServices,
      spotlight: true,
    },
    S05: { source: serviceStatus, path: scene("changed"), target: row("api"), prepare: openServices, spotlight: true },
    S06: {
      source: serviceStatus,
      target: row("api"),
      prepare: openServices,
      spotlight: true,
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
    S07: { source: serviceStatus, target: row("database"), prepare: openServices, spotlight: true },
    S08: {
      source: shared("RestartStackButton.tsx"),
      path: scene("changed"),
      target: testId("RestartStackButton"),
      prepare: openServices,
      spotlight: true,
    },
    S09: {
      source: serviceStatus,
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
      source: [worktreePicker, devtools("serviceStatusPanel/components/WorktreeStatusPanel.tsx")],
      target: worktreesPanel,
      prepare: openWorktrees,
    },
    W02: {
      source: worktreePicker,
      target: `${testId("WorktreePicker")} label:has-text("configured")`,
      prepare: openWorktrees,
      spotlight: true,
    },
    W03: {
      source: worktreePicker,
      target: panel("WorktreePicker--unavailable"),
      prepare: async (page) => {
        await openWorktrees(page);
        await page.locator(trigger("WorktreePicker--unavailable")).click();
      },
    },
    W04: {
      source: [devtools("serviceStatusPanel/components/WorktreeStatusPanel.tsx"), worktreePicker],
      target: worktreesPanel,
      prepare: openWorktrees,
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
      source: worktreePicker,
      path: scene("worktreeError"),
      target: worktreesPanel,
      prepare: openWorktrees,
    },

    L01: { source: minimap, target: testId("LogMinimap"), padding: 0, viewport: low, spotlight: true },
    L02: {
      source: minimap,
      target: testId("LogMinimap--preview"),
      viewport: { width: 780, height: 480 },
      prepare: (page) => pointAtLogs(page, 772, 380),
    },
    L03: {
      source: minimap,
      target: `${testId("LogMinimap--preview")} li:has-text("payment provider") >> nth=0`,
      viewport: { width: 780, height: 480 },
      prepare: (page) => pointAtLogs(page, 772, 380),
      spotlight: true,
    },
    L04: {
      source: minimap,
      target: testId("LogMinimap"),
      viewport: { width: 780, height: 468 },
      prepare: (page) => page.locator(testId("LogMinimap")).waitFor(),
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

    C01: { source: chatPanel, target: chat, path: scene("", "finished"), prepare: openConversation },
    C02: {
      source: chatPanel,
      target: `${chat} header >> nth=0`,
      path: scene("", "finished"),
      prepare: openConversation,
      spotlight: true,
    },
    C03: {
      source: devtools("agentChat/components/CompactChat.tsx"),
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
      source: chatPanel,
      target: "body",
      path: scene("", "finished"),
      prepare: openExpandedConversation,
      viewport: { width: 1000, height: 600 },
      padding: 0,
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
      target: 'button:has-text("Allow Once")',
      prepare: openExpandedConversation,
    },
    C11: {
      source: [
        devtools("agentChat/questions/components/ChatQuestionRequest.tsx"),
        devtools("agentChat/questions/components/ChatQuestionField.tsx"),
      ],
      path: scene("", "question"),
      target: testId("ApprovalRequests"),
      prepare: openExpandedConversation,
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
      target: testId("ChatUserText"),
      prepare: openExpandedConversation,
      spotlight: true,
    },
    C14: {
      source: chatPanel,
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
      source: [
        devtools("annotationComposer/components/AnnotationSelectionOverlay.tsx"),
        shared("HighlightOverlay.tsx"),
      ],
      target: "button.shop",
      prepare: selectButton,
      padding: 40,
    },
    A04: {
      source: [
        devtools("annotationComposer/components/AnnotationSelectionOverlay.tsx"),
        shared("HighlightOverlay.tsx"),
      ],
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
      target: "main",
      viewport: { width: 1000, height: 700 },
      prepare: drawShapes,
    },
    A06: {
      source: devtools("agentChat/components/PageContextList.tsx"),
      target: testId("PageContextList"),
      prepare: async (page) => {
        await selectButton(page);
        await page.locator("button.shop").click();
        await pickTool(page, "Arrow");
        await drag(page, [420, 200], [280, 262]);
      },
      spotlight: true,
    },
    A07: {
      source: devtools("agentChat/components/TabShareActions.tsx"),
      target: testId("TabShareActions"),
      prepare: async (page) => {
        await openChat(page);
        await press("Share Tab")(page);
        await page.getByRole("button", { name: "Include Tab Snapshot" }).waitFor();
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
      viewport: { width: 1000, height: 640 },
      prepare: async (page) => {
        await openChat(page);
        await press("Share Tab")(page);
        await page.getByRole("button", { name: "Include Tab Snapshot" }).waitFor();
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
      },
      seconds: 3,
      poster: 0.9,
      frame: async (page, t) => {
        if (t === 0) await page.mouse.down();
        await moveBetween(page, [430, 170], [280, 262], progress(t, 0.15, 0.65));
        if (t >= 0.7) await page.mouse.up();
      },
    },

    E01: {
      source: configEditor,
      path: scene("editor"),
      target: testId("ConfigEditorPanel--content"),
      viewport: { width: 780, height: 468 },
      prepare: press("Config"),
      padding: 0,
    },
    E02: {
      source: [configEditor, devtools("configEditor/readConfigDiagnostics.ts")],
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
      source: [configEditor, devtools("configEditor/readConfigCompletions.ts")],
      path: scene("editor"),
      target: ".cm-tooltip-autocomplete",
      viewport: { width: 1000, height: 600 },
      prepare: async (page) => {
        await editManifest(page, "\nc");
        await page.keyboard.press("Control+Space");
      },
    },
    E04: {
      source: configEditor,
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
    },
    E06: {
      source: devtools("reactHighlight/reactHighlightOverlay.ts"),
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

    P01: { source: recoveryPage, path: "/pages/starting", target: "main", viewport: { width: 780, height: 468 } },
    P02: { source: recoveryPage, path: "/pages/exited", target: "main", viewport: { width: 800, height: 480 } },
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
    },
    P05: {
      source: pages("StatusPage.tsx"),
      path: "/pages/not-found",
      target: "main",
      viewport: { width: 780, height: 468 },
    },
    P06: {
      source: pages("StatusPage.tsx"),
      path: "/pages/unavailable",
      target: "main",
      viewport: { width: 780, height: 468 },
    },
    P07: {
      source: pages("StackDirectoryPage.tsx"),
      path: "/pages/stacks",
      target: "main > header",
      viewport: { width: 860, height: 516 },
    },
    P08: {
      source: pages("StackDirectoryCard.tsx"),
      path: "/pages/stacks",
      target: `${testId("StackDirectoryCard")} >> nth=0`,
      viewport: { width: 780, height: 1100 },
    },
    P09: {
      source: pages("StackDirectoryCard.tsx"),
      path: "/pages/stacks",
      target: `${testId("StackDirectoryCard--file-toggle")} >> nth=0`,
      viewport: { width: 780, height: 1500 },
      prepare: async (page) => {
        await page.locator(testId("StackDirectoryCard--configuration-toggle")).first().click();
        await page.locator(testId("StackDirectoryCard--file-toggle")).click();
      },
    },
    P10: {
      source: pages("StackDirectoryCard.tsx"),
      path: "/pages/stacks",
      target: `${testId("StackDirectoryCard")} >> nth=1`,
      viewport: { width: 780, height: 1100 },
    },
    P11: {
      source: pages("StackDirectoryPage.tsx"),
      path: "/pages/no-stacks",
      target: "main",
      viewport: { width: 780, height: 468 },
    },
    P12: {
      source: pages("FilePage.tsx"),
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
      source: pages("FilePage.tsx"),
      path: "/pages/markdown",
      target: "main > header",
      viewport: { width: 780, height: 468 },
    },
    P15: {
      source: "src/statusPages/renderFrontMatter.ts",
      path: "/pages/markdown",
      target: "#rendered table >> nth=0",
      viewport: { width: 780, height: 700 },
      spotlight: true,
    },
    P16: {
      source: [pages("FilePage.tsx"), "src/statusPages/hooks/useMarkdownSource.ts"],
      path: "/pages/markdown",
      target: "#toggle-source",
      viewport: { width: 780, height: 700 },
      prepare: (page) => page.locator("#toggle-source").click(),
      spotlight: true,
    },
    P17: {
      source: pages("AgentActivityPage.tsx"),
      path: "/pages/activity",
      target: "body",
      viewport: { width: 900, height: 540 },
      padding: 0,
    },
    P18: {
      source: pages("AgentActivityPage.tsx"),
      path: "/pages/activity",
      target: '[data-sidebar="menu"]',
      viewport: { width: 900, height: 540 },
      spotlight: true,
    },
    P19: {
      source: pages("AgentActivityPage.tsx"),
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
  }),
};
