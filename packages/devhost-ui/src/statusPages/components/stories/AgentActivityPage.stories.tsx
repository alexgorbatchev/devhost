import type { Meta, StoryObj } from "@storybook/react";
import { expect, userEvent, waitFor, within } from "storybook/test";
import { AgentActivityPage } from "../AgentActivityPage";
import { ACTIVITY_STORY_AGENTS_URL, installAgentActivityStream, sendAgentActivity } from "./helpers";

const meta: Meta<typeof AgentActivityPage> = {
  component: AgentActivityPage,
  title: "@alexgorbatchev/devhost-ui/statusPages/components/AgentActivityPage",
  args: {
    title: "Agent activity",
    message: "What the agents in this checkout do from now on.",
    streamURL: "ws://127.0.0.1:4000/__devhost__/ws/agents/activity",
    agentsURL: ACTIVITY_STORY_AGENTS_URL,
  },
  beforeEach: installAgentActivityStream,
};
export default meta;
type Story = StoryObj<typeof meta>;

const OUTPUT = Array.from({ length: 30 }, (_, index) => `line ${index + 1}`).join("\n");

export const WaitsForActivityWithoutHistory: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(await canvas.findByText("Waiting for activity")).toBeVisible();
    expect(await canvas.findByText("Live")).toBeVisible();
    expect(
      await canvas.findByText(
        "Watching 2 agents. Events appear here as they work; nothing from before this page opened is shown.",
      ),
    ).toBeVisible();
  },
};

export const PairsEachToolCallWithItsOutput: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByText("Live");
    sendAgentActivity({
      harness: "claude-code",
      pid: 11,
      eventType: "tool_call",
      timestamp: 1,
      toolName: "Bash",
      call: 1,
      toolInput: { command: "bun test", description: "Run the tests" },
    });
    sendAgentActivity({
      harness: "claude-code",
      pid: 11,
      eventType: "tool_result",
      timestamp: 2,
      call: 1,
      text: OUTPUT,
    });
    sendAgentActivity({
      harness: "claude-code",
      pid: 11,
      eventType: "tool_call",
      timestamp: 3,
      toolName: "Bash",
      call: 2,
      toolInput: { command: "ls /missing" },
    });
    sendAgentActivity({
      harness: "claude-code",
      pid: 11,
      eventType: "tool_result",
      timestamp: 4,
      call: 2,
      text: "No such file or directory",
      isError: true,
      exitCode: 2,
    });
    await waitFor(() => expect(canvas.getAllByTestId("AgentActivityEntry")).toHaveLength(2));
    const [failed, passed] = canvas.getAllByTestId("AgentActivityEntry");
    expect(failed).toHaveTextContent("Failed · exit 2");
    expect(failed).toHaveTextContent("No such file or directory");
    expect(passed).toHaveTextContent("bun test");
    expect(passed).toHaveTextContent("done");
    // A routine call is one line: its output and arguments open together.
    expect(passed).toHaveTextContent("30 lines");
    expect(within(passed as HTMLElement).getByText(/line 30/)).not.toBeVisible();
    await userEvent.click(within(passed as HTMLElement).getByTestId("ToolCall--summary"));
    expect(within(passed as HTMLElement).getByText(/line 30/)).toBeVisible();
    expect(within(passed as HTMLElement).getByText("Run the tests")).toBeVisible();
  },
};

export const NamesAndFiltersAgents: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByText("Live");
    sendAgentActivity({
      harness: "claude-code",
      pid: 11,
      eventType: "message",
      timestamp: 1,
      role: "user",
      text: "Fix the heading",
    });
    sendAgentActivity({
      harness: "codex",
      pid: 12,
      eventType: "message",
      timestamp: 2,
      role: "assistant",
      text: "Measured",
    });
    const filters = await canvas.findByRole("group", { name: "Show activity from" });
    const codex = await within(filters).findByRole("button", { name: /relay latency/ });
    await waitFor(() => expect(canvas.getAllByTestId("AgentActivityEntry")).toHaveLength(2));
    // Rows drop the project name every agent shares.
    expect(canvas.getAllByText("relay latency")[0]).toBeVisible();
    await userEvent.click(codex);
    expect(codex).toHaveAttribute("aria-pressed", "true");
    await waitFor(() => expect(canvas.getAllByTestId("AgentActivityEntry")).toHaveLength(1));
    expect(canvas.getByTestId("AgentActivityEntry")).toHaveTextContent("Measured");
    await userEvent.click(within(filters).getByRole("button", { name: /All agents/ }));
    await waitFor(() => expect(canvas.getAllByTestId("AgentActivityEntry")).toHaveLength(2));
  },
};

export const OffersAWayBackFromAQuietAgent: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByText("Live");
    sendAgentActivity({
      harness: "claude-code",
      pid: 11,
      eventType: "message",
      timestamp: 1,
      role: "user",
      text: "Go",
    });
    const filters = await canvas.findByRole("group", { name: "Show activity from" });
    // The agent waiting for approval says so on its chip.
    const quiet = await within(filters).findByRole("button", { name: /relay latency/ });
    expect(quiet).toHaveTextContent("needs approval");
    await userEvent.click(quiet);
    expect(await canvas.findByText("Nothing from devhost: relay latency yet")).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Show all agents" }));
    expect(await canvas.findByText("Go")).toBeVisible();
  },
};

export const PauseHoldsTheFeedWhileReading: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByText("Live");
    sendAgentActivity({
      harness: "codex",
      pid: 12,
      eventType: "turn_start",
      timestamp: 1,
      role: "user",
      text: "First",
    });
    await canvas.findByText("First");
    await userEvent.click(canvas.getByRole("button", { name: "Pause" }));
    sendAgentActivity({
      harness: "codex",
      pid: 12,
      eventType: "message",
      timestamp: 2,
      role: "assistant",
      text: "Second",
    });
    expect(await canvas.findByText("Paused")).toBeVisible();
    expect(canvas.getByRole("status")).toHaveTextContent("Live");
    expect(await canvas.findByText("1 new")).toBeVisible();
    const resume = canvas.getByRole("button", { name: "Resume" });
    expect(canvas.queryByText("Second")).toBeNull();
    await userEvent.click(resume);
    expect(await canvas.findByText("Second")).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Clear all" }));
    expect(await canvas.findByText("Waiting for activity")).toBeVisible();
    // Clearing can be taken back for a few seconds, with what arrived since.
    sendAgentActivity({
      harness: "codex",
      pid: 12,
      eventType: "message",
      timestamp: 3,
      role: "assistant",
      text: "Third",
    });
    await canvas.findByText("Third");
    await userEvent.click(canvas.getByRole("button", { name: "Undo clear" }));
    expect(await canvas.findByText("First")).toBeVisible();
    expect(canvas.getByText("Third")).toBeVisible();
    expect(canvas.getByRole("button", { name: "Clear all" })).toBeVisible();
  },
};

export const UndoingAClearWhilePausedStaysPaused: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByText("Live");
    sendAgentActivity({ harness: "codex", pid: 12, eventType: "message", timestamp: 1, role: "user", text: "Read me" });
    await canvas.findByText("Read me");
    await userEvent.click(canvas.getByRole("button", { name: "Pause" }));
    await userEvent.click(canvas.getByRole("button", { name: "Clear all" }));
    sendAgentActivity({
      harness: "codex",
      pid: 12,
      eventType: "message",
      timestamp: 2,
      role: "assistant",
      text: "Later",
    });
    await userEvent.click(await canvas.findByRole("button", { name: "Undo clear" }));
    expect(await canvas.findByText("Read me")).toBeVisible();
    expect(canvas.queryByText("Later")).toBeNull();
    expect(canvas.getByRole("button", { name: "Resume" })).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Resume" }));
    expect(await canvas.findByText("Later")).toBeVisible();
  },
};

export const MovesFocusToTheFilterChosenFromARow: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByText("Live");
    sendAgentActivity({
      harness: "claude-code",
      pid: 11,
      eventType: "message",
      timestamp: 1,
      role: "user",
      text: "Go",
    });
    sendAgentActivity({
      harness: "codex",
      pid: 12,
      eventType: "message",
      timestamp: 2,
      role: "assistant",
      text: "On it",
    });
    const rowAgent = await canvas.findByRole("button", { name: /^Show only devhost: relay latency/ });
    await userEvent.click(rowAgent);
    const filters = canvas.getByRole("group", { name: "Show activity from" });
    const chip = within(filters).getByRole("button", { name: /relay latency/ });
    await waitFor(() => expect(chip).toHaveFocus());
    expect(chip).toHaveAttribute("aria-pressed", "true");
  },
};

export const UsesASelectWhenChipsWouldWrap: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByText("Live");
    for (const pid of [21, 22, 23, 24, 25])
      sendAgentActivity({
        harness: "pi",
        pid,
        eventType: "message",
        timestamp: pid,
        role: "assistant",
        text: `pi ${pid}`,
      });
    const select = await canvas.findByRole("combobox", { name: "Agent" });
    expect(select).toBeVisible();
    expect(canvas.queryByRole("group", { name: "Show activity from" })).toBeNull();
    await userEvent.selectOptions(select, "pi:23");
    await waitFor(() => expect(canvas.getAllByTestId("AgentActivityEntry")).toHaveLength(1));
    expect(canvas.getByTestId("AgentActivityEntry")).toHaveTextContent("pi 23");
  },
};

export const ShowsSessionStartsInTimeOrder: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByText("Live");
    const now = Date.now();
    sendAgentActivity({ harness: "codex", pid: 12, eventType: "run_started", timestamp: now + 3_000 });
    // Reported when the stream opens, from before the page did.
    sendAgentActivity({ harness: "claude-code", pid: 11, eventType: "run_started", timestamp: now - 60_000 });
    sendAgentActivity({ harness: "codex", pid: 12, eventType: "turn_end", timestamp: now + 2_000 });
    sendAgentActivity({ harness: "codex", pid: 12, eventType: "title_change", timestamp: now + 4_000 });
    await waitFor(() => expect(canvas.getAllByTestId("AgentActivityEntry")).toHaveLength(3));
    expect(canvas.getAllByTestId("AgentActivityEntry").map((row) => row.textContent)).toEqual([
      expect.stringContaining("Session started"),
      expect.stringContaining("Turn finished"),
      expect.stringContaining("Already running when this page opened"),
    ]);
  },
};
