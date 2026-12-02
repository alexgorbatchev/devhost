import { createRoot } from "react-dom/client";
import { jsx } from "react/jsx-runtime";
import { AgentActivityPage } from "./components/AgentActivityPage";
import { createActivityAgentsURL } from "./createActivityAgentsURL";
import { createAgentActivityStreamURL } from "./createAgentActivityStreamURL";
import { statusPageSchema } from "./statusPageSchema";

// The activity page has its own bundle, so the other status pages, which inline theirs, do not carry its chat UI.
const root = document.getElementById("devhost-status");
const payload = document.getElementById("devhost-status-data");
if (root && payload) {
  const data = statusPageSchema.parse(JSON.parse(payload.textContent ?? ""));
  // Imperative document bootstrap, following the status pages; the component owns all JSX.
  createRoot(root).render(
    jsx(AgentActivityPage, {
      title: data.title,
      streamURL: createAgentActivityStreamURL(window.location),
      agentsURL: createActivityAgentsURL(window.location),
    }),
  );
}
