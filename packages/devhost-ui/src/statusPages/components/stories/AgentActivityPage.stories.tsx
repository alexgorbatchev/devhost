import type { Meta, StoryObj } from "@storybook/react";
import { expect, userEvent, waitFor, within } from "storybook/test";
import type { AgentActivityEvent } from "../../hooks/useAgentActivity";
import { AgentActivityPage } from "../AgentActivityPage";
import { ACTIVITY_STORY_AGENTS_URL, installAgentActivityStream, sendAgentActivity } from "./helpers";
import "../../agentActivity.css";

const meta: Meta<typeof AgentActivityPage> = {
  component: AgentActivityPage,
  title: "@alexgorbatchev/devhost-ui/statusPages/components/AgentActivityPage",
  args: {
    title: "Agent activity",
    streamURL: "ws://127.0.0.1:4000/__devhost__/ws/agents/activity",
    agentsURL: ACTIVITY_STORY_AGENTS_URL,
  },
  parameters: { layout: "fullscreen" },
  beforeEach: installAgentActivityStream,
};
export default meta;
type Story = StoryObj<typeof meta>;

const claude = { harness: "claude-code", pid: 11 } as const;
const codex = { harness: "codex", pid: 12 } as const;

/** A short real-looking session: a prompt, some reasoning, two tool calls (one failing), and a reply. */
const CONVERSATION: readonly AgentActivityEvent[] = [
  { ...claude, eventType: "message", timestamp: 1, role: "user", text: "The heading wraps on phones. Fix it." },
  {
    ...claude,
    eventType: "thinking",
    timestamp: 2,
    role: "assistant",
    text: "I should find where the heading is styled.",
  },
  { ...claude, eventType: "turn_end", timestamp: 3, role: "assistant", text: "Let me find the heading styles." },
  {
    ...claude,
    eventType: "tool_call",
    timestamp: 4,
    toolName: "Bash",
    call: 1,
    toolInput: { command: "rg -n 'text-4xl' src", description: "Find the heading size" },
  },
  { ...claude, eventType: "tool_result", timestamp: 5, call: 1, text: 'src/Header.tsx:12:  <h1 className="text-4xl">' },
  {
    ...claude,
    eventType: "tool_call",
    timestamp: 6,
    toolName: "Bash",
    call: 2,
    toolInput: { command: "bun test src/Header.test.tsx" },
  },
  {
    ...claude,
    eventType: "tool_result",
    timestamp: 7,
    call: 2,
    text: "1 fail\nExpected one line, got two",
    isError: true,
  },
  {
    ...claude,
    eventType: "turn_end",
    timestamp: 8,
    role: "assistant",
    text: "The heading uses `text-4xl` at every width. I made it `text-2xl` below the `sm` breakpoint, and the test passes now.",
  },
];

function sendConversation(): void {
  for (const event of CONVERSATION) sendAgentActivity(event);
}

export const WaitsForTheSelectedSession: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(await canvas.findByText("Live")).toBeVisible();
    expect(await canvas.findByText("Waiting for devhost: fix heading")).toBeVisible();
    expect(canvas.getByText("Only activity since this page opened is shown.")).toBeVisible();
  },
};

export const ShowsASessionAsAConversation: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByText("Live");
    sendConversation();
    // Messages fade in, so visibility is awaited, not read once.
    const prompt = await canvas.findByText("The heading wraps on phones. Fix it.");
    await waitFor(() => expect(prompt).toBeVisible());
    const reply = await canvas.findByText(/I made it/);
    await waitFor(() => expect(reply).toBeVisible());
    // Tool calls fold into one group; opened, each reads as Claude Code shows it, with a failure marked as one.
    await userEvent.click(canvas.getByRole("button", { name: "2 tool calls" }));
    const passed = await canvas.findByRole("button", { name: /Used tool: Bash\(rg -n 'text-4xl' src\)/ });
    await waitFor(() => expect(passed).toBeVisible());
    const failed = canvas.getByRole("button", { name: /Failed tool: Bash\(bun test src\/Header.test.tsx\)/ });
    await userEvent.click(failed);
    const output = await canvas.findByText(/Expected one line, got two/);
    await waitFor(() => expect(output).toBeVisible());
    // The page only watches: there is nowhere to type.
    expect(canvas.queryByRole("textbox")).toBeNull();
  },
};

export const SwitchesSessionsFromTheSidebar: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByText("Live");
    sendConversation();
    sendAgentActivity({
      ...codex,
      eventType: "message",
      timestamp: 9,
      role: "user",
      text: "Measure the relay latency.",
    });
    // The session that acted last is shown until another is chosen.
    const codexPrompt = await canvas.findByText("Measure the relay latency.");
    await waitFor(() => expect(codexPrompt).toBeVisible());
    await userEvent.click(canvas.getByRole("button", { name: /fix heading/ }));
    const claudePrompt = await canvas.findByText("The heading wraps on phones. Fix it.");
    await waitFor(() => expect(claudePrompt).toBeVisible());
    await waitFor(() => expect(canvas.queryByText("Measure the relay latency.")).toBeNull());
    // The session waiting for approval says so in the sidebar.
    expect(canvas.getByRole("button", { name: /relay latency/ })).toHaveTextContent("Needs approval");
  },
};
