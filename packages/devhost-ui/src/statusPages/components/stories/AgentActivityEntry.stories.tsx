import type { Meta, StoryObj } from "@storybook/react";
import { expect, fn, userEvent, within } from "storybook/test";
import type { ActivityEntry, IActivityToolEntry } from "../../foldAgentActivity";
import { AgentActivityEntry } from "../AgentActivityEntry";
import "./helpers";

const tool: IActivityToolEntry = {
  kind: "tool",
  key: 1,
  agentKey: "claude-code:11",
  harness: "claude-code",
  pid: 11,
  timestamp: Date.UTC(2026, 11, 2, 10, 46, 4),
  toolName: "Bash",
  input: { command: "bun test", description: "Run the tests" },
  summary: "bun test",
  isPathSummary: false,
  isTracked: true,
  isAbandoned: false,
  hasCall: true,
};

const FAILURE = Array.from({ length: 12 }, (_, index) => `failure detail ${index + 1}`).join("\n");

const meta: Meta<typeof AgentActivityEntry> = {
  component: AgentActivityEntry,
  title: "@alexgorbatchev/devhost-ui/statusPages/components/AgentActivityEntry",
  args: {
    entry: tool,
    agent: {
      label: "devhost: fix heading",
      shortLabel: "fix heading",
      suffix: "11",
      detail: "devhost: fix heading · Claude Code · PID 11",
      toneClassName: "bg-primary",
    },
    isAgentShown: true,
    onSelectAgent: fn(),
  },
  render: (args) => (
    <ol className="m-0 list-none p-4">
      <AgentActivityEntry {...args} />
    </ol>
  ),
};
export default meta;
type Story = StoryObj<typeof meta>;

export const AwaitsTheResultOfATrackedCall: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByTestId("ToolStatus")).toHaveTextContent("awaiting result");
    await userEvent.click(
      canvas.getByRole("button", { name: "Show only devhost: fix heading · Claude Code · PID 11" }),
    );
    expect(args.onSelectAgent).toHaveBeenCalledOnce();
  },
};

export const SaysWhenAResultWillNotCome: Story = {
  args: { entry: { ...tool, isAbandoned: true }, isAgentShown: false },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByTestId("ToolStatus")).toHaveTextContent("result not reported");
    expect(canvas.queryByTestId("AgentCell")).toBeNull();
  },
};

export const FoldsSuccessfulOutput: Story = {
  args: { entry: { ...tool, result: { text: "a\nb\nc", isError: false, exitCode: 0 } } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByTestId("ToolStatus")).toHaveTextContent("exit 0");
    expect(canvas.getByTestId("ToolCall--summary")).toHaveTextContent("3 lines");
    expect(canvas.getByText("a b c")).not.toBeVisible();
    await userEvent.click(canvas.getByTestId("ToolCall--summary"));
    expect(canvas.getByText("a b c")).toBeVisible();
  },
};

export const ShowsTheStartOfAFailure: Story = {
  args: { entry: { ...tool, result: { text: FAILURE, isError: true, exitCode: 3 } } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByTestId("ToolStatus")).toHaveTextContent("Failed · exit 3");
    // The end of a failure, where the error usually is, shows without opening.
    expect(canvas.getByText("… 9 earlier lines failure detail 10 failure detail 11 failure detail 12")).toBeVisible();
    await userEvent.click(canvas.getByText("Show full output"));
    expect(canvas.getByText(/^failure detail 1 failure detail 2/)).toBeVisible();
  },
};

export const OpensEveryArgument: Story = {
  args: {
    entry: {
      ...tool,
      toolName: "Read",
      input: { file_path: "/home/user/project/packages/ui/src/components/Header.tsx", limit: "40" },
      summary: "/home/user/project/packages/ui/src/components/Header.tsx",
      isPathSummary: true,
      result: { text: "1 export function Header() {}", isError: false },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByTestId("ToolStatus")).toHaveTextContent("done");
    expect(canvas.getByText("40")).not.toBeVisible();
    await userEvent.click(canvas.getByTestId("ToolCall--summary"));
    expect(canvas.getByText("40")).toBeVisible();
  },
};

const LONG_REPLY = Array.from({ length: 8 }, (_, index) => `Step ${index + 1} of the plan.`).join("\n");

export const PreviewsALongReply: Story = {
  args: { entry: { ...tool, kind: "reply", text: LONG_REPLY }, isAgentShown: false },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const message = canvas.getByTestId("MessageText");
    expect(message.getBoundingClientRect().height).toBeLessThan(160);
    await userEvent.click(canvas.getByText("Show the whole message"));
    expect(canvas.getByText("Show less")).toBeVisible();
    expect(message.getBoundingClientRect().height).toBeGreaterThan(160);
  },
};

const messages: readonly ActivityEntry[] = [
  { ...tool, kind: "prompt", text: "Fix the heading" },
  { ...tool, kind: "reply", text: "The heading now wraps." },
  { ...tool, kind: "thinking", text: "Checking the layout first." },
  { ...tool, kind: "error", text: "Rate limited" },
  { ...tool, kind: "lifecycle", label: "Turn finished", text: "" },
];

export const ShowsMessagesAndLifecycleNotes: Story = {
  render: (args) => (
    <ol className="m-0 list-none p-4">
      {messages.map((entry, index) => (
        <AgentActivityEntry key={index} {...args} entry={entry} />
      ))}
    </ol>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const rows = canvas.getAllByTestId("AgentActivityEntry");
    expect(rows.map((row) => row.dataset.kind)).toEqual(["prompt", "reply", "thinking", "error", "lifecycle"]);
    expect(canvas.getByText("Checking the layout first.")).not.toBeVisible();
    await userEvent.click(canvas.getByText("Show reasoning"));
    expect(canvas.getByText("Checking the layout first.")).toBeVisible();
    expect(canvas.getByText("Rate limited")).toBeVisible();
  },
};
