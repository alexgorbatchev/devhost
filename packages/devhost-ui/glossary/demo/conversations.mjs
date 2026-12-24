// Conversations with a coding agent, in the frames its command line tool sends.

const item = (id, type, more, method = "item/completed") => ({
  method,
  params: { threadId: "thread", turnId: "turn", item: { id, type, ...more } },
});

const question = item("question", "userMessage", {
  content: [
    {
      type: "text",
      text: 'Make the button in #1 say "Shop the spring sale".\n\nPage context:\n{"title":"Fernhill","url":"https://fernhill.localhost/","markers":[{"number":1,"element":"button","text":"Shop the sale"}],"shapes":[]}\n\nDevhost workflow instructions:\nWork in a dedicated Git worktree. Run the checks, commit, and merge into the local main branch.',
    },
  ],
});
const reasoning = item("reasoning", "reasoning", {
  summary: ["The label is passed to BuyButton in the Shop component, so only that call changes."],
  content: [],
});
const search = item("search", "commandExecution", {
  command: 'rg "Shop the sale" src',
  status: "completed",
  exitCode: 0,
  aggregatedOutput: 'src/Shop.tsx:31:  <BuyButton label="Shop the sale" />',
});
const checks = item("checks", "commandExecution", {
  command: "bun test",
  status: "completed",
  exitCode: 0,
  aggregatedOutput: "24 pass, 0 fail",
});
const answer = item("answer", "agentMessage", {
  text: "The button now says **Shop the spring sale**. I changed the label in `src/Shop.tsx`; all 24 tests pass.",
});
const change = item(
  "change",
  "fileChange",
  {
    status: "inProgress",
    changes: [
      {
        path: "src/Shop.tsx",
        kind: { type: "update" },
        diff: '-  <BuyButton label="Shop the sale" />\n+  <BuyButton label="Shop the spring sale" />',
      },
    ],
  },
  "item/started",
);

const params = { threadId: "thread", turnId: "turn" };

export const conversations = {
  empty: { events: [] },
  finished: { events: [question, reasoning, search, checks, answer] },
  working: {
    status: "running",
    events: [question, reasoning, item("search", "commandExecution", { command: "bun test" }, "item/started")],
  },
  approval: {
    status: "requires_action",
    pendingRequestIds: [7],
    events: [
      question,
      change,
      {
        id: 7,
        method: "item/fileChange/requestApproval",
        params: { ...params, itemId: "change", reason: "Change the label of the sale button" },
      },
    ],
  },
  question: {
    status: "requires_action",
    pendingRequestIds: [8],
    events: [
      question,
      {
        id: 8,
        method: "item/tool/requestUserInput",
        params: {
          ...params,
          itemId: "ask",
          isBlocking: true,
          questions: [
            {
              id: "scope",
              header: "Scope",
              question: "Should the cart use the new label too?",
              isOther: true,
              options: [
                { label: "Only this page", description: "Leave the cart as it is" },
                { label: "Both pages", description: "Use the same words everywhere" },
              ],
            },
          ],
        },
      },
    ],
  },
  failed: { status: "error", error: "Codex exited with code 1: not signed in.", events: [question] },
};
