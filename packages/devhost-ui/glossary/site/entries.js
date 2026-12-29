// Codes are permanent. Requests, links and media files all refer to them.
export const title = "devhost Glossary";
export const intro =
  "Use a name or code to ask for changes, like “Make S02 taller.” Each example lists what you can adjust.";
export const app = { name: "devhost", href: "https://alexgorbatchev.github.io/devhost/" };

// The part of the interface each example shows, in CSS pixels.
export const size = { width: 480, height: 288 };

// The first letter of each code selects its group.
export const groups = {
  T: "Toolbar",
  N: "Notices",
  S: "Services",
  W: "Worktrees",
  L: "Logs",
  C: "Chat",
  A: "Page Context",
  E: "Editing",
  P: "Pages",
};

// Codes of removed entries. Never give one to something else.
export const retired = ["L01", "L02", "L04"];

export const entries = [
  {
    code: "T01",
    name: "Toolbar",
    description:
      "The bar devhost adds to every page it serves. It sits in a corner of the window and splits into segments: the stack, its services, the branch, the machine's load, tools and chat.",
    adjustments: [
      ["Order", "Services and branch come before the tools now; Chat could come first."],
      ["Narrow windows", "The repository badge opens all toolbar controls in a popup."],
    ],
    keywords: "devtools bar strip dock widget",
  },
  {
    code: "T02",
    name: "Stack Name",
    description:
      "The “dh” mark and the stack name on wide screens. Clicking it collapses the toolbar. On a narrow screen the badge shows the repository name when available and opens the controls popup.",
    adjustments: [
      ["Label", "The mark and the name show now; the mark alone would be shorter."],
      ["Click", "A click collapses the toolbar now; it could open the list of running stacks."],
    ],
    keywords: "project title logo collapse button",
  },
  {
    code: "T03",
    name: "Collapsed Toolbar",
    description:
      "What remains after a click on the stack name: the “dh” mark and one dot with the worst state of all services. The browser remembers whether the toolbar is collapsed or expanded when you reload.",
    adjustments: [["Detail", "One dot stands for all services now; the count of those up could stay beside it."]],
    keywords: "minimized hidden folded health indicator status dot",
  },
  {
    code: "T04",
    name: "Service Health",
    description: "One dot for each service and a count of those that are up. It opens the Services panel.",
    adjustments: [
      ["Dots", "One for each service now; a large stack could have one for each repository."],
      ["Count", "It always shows now; it could show only when a service is down."],
    ],
    keywords: "status indicator lights up down button",
  },
  {
    code: "T05",
    name: "Changed Services Badge",
    description:
      "Appears beside the dots when files of running services changed since they started. The round arrow next to it restarts just those services.",
    adjustments: [
      ["Label", "It gives a number now; it could name the changed services."],
      ["Restart", "One click restarts them now; it could ask first when several changed."],
    ],
    keywords: "dirty stale restart needed watch warning",
  },
  {
    code: "T06",
    name: "Worktree Button",
    description:
      "The fork icon and the branch the stack runs from. It turns red when a checkout can't be used, and opens the Worktrees panel.",
    adjustments: [
      ["Branch name", "It shows in full while there is room now; it could always be cut to a few words."],
      ["Trouble", "Only the icon turns red now; the branch name could as well."],
    ],
    keywords: "git branch checkout fork",
  },
  {
    code: "T07",
    name: "Resource Readouts",
    description: "How much of the machine's processor, memory and disk is in use. High values change color.",
    adjustments: [
      ["Readouts", "Processor, memory and disk now; it could leave out disk or add network."],
      ["Form", "A bar and a percentage now; the percentage alone would be narrower."],
      ["Warnings", "Two steps now, amber and then red; there could be just one."],
    ],
    keywords: "cpu memory ram disk usage percent meter monitor",
  },
  {
    code: "T08",
    name: "Config Button",
    description: "Opens the config editor. It shows only when the editor is turned on for the project.",
    adjustments: [
      ["Label", "An icon and a word now; the icon alone would be narrower."],
      ["Rejected change", "The whole button turns red now; a small dot would be calmer."],
    ],
    keywords: "settings manifest configuration edit toml",
  },
  {
    code: "T09",
    name: "Third-Party Devtools Buttons",
    description:
      "One button for each supported inspector the page itself contains, such as TanStack Query. It opens that inspector.",
    adjustments: [["Grouping", "One button for each inspector now; they could share a menu."]],
    keywords: "external launchers tanstack query router redux vue jotai form inspector",
  },
  {
    code: "T10",
    name: "Running Agents",
    description:
      "A list of the coding agents in this checkout and what each is doing, behind a button that counts them. It includes agents that were started elsewhere.",
    adjustments: [
      ["Detail", "State, folder and time of the last activity now; it could name the file being edited."],
      ["Count", "It includes idle agents now; it could count only those at work."],
    ],
    keywords: "claude codex sessions activity list working waiting idle",
  },
  {
    code: "T11",
    name: "Hold Reloads",
    description:
      "A switch that stops scripts, such as a dev server, from reloading the page. It is highlighted while on.",
    adjustments: [
      ["Visibility", "It shows before anything reloads now; it could appear only after a reload."],
      ["On state", "The whole button is filled now; a small switch would be quieter."],
    ],
    keywords: "disable reload hot refresh pause toggle live",
  },
  {
    code: "T12",
    name: "Chat Button",
    description:
      "Opens and closes chat with a coding agent. The button is highlighted while chat is open, and its icon spins while the agent works.",
    adjustments: [
      ["Busy icon", "A spinner replaces the message icon now; a dot beside it would be calmer."],
      ["New answers", "Nothing marks an answer that came while chat was closed; a dot could."],
    ],
    keywords: "agent assistant ai message conversation",
  },
  {
    code: "T13",
    name: "Mobile Controls Popup",
    description:
      "Tap the repository badge to see the current branch, service health, machine usage, and available tools. Tap outside the popup or press Escape to dismiss it.",
    adjustments: [["Width", "The two-column popup stays close to the right edge and shrinks on very narrow screens."]],
    keywords: "phone mobile repository branch toolbar menu",
  },
  {
    code: "N01",
    name: "Reload Blocked Notice",
    description: "Appears next to the toolbar when Hold Reloads stopped a reload. It offers to reload now.",
    adjustments: [
      ["Cause", "It says that something tried to reload now; it could name the script."],
      ["Duration", "It stays until you close it now; it could fade by itself."],
    ],
    keywords: "held refresh message alert banner",
  },
  {
    code: "N02",
    name: "Hot Reloading Notice",
    description: "Points out that the page's dev server reloads it by itself. A button asks chat to turn that off.",
    adjustments: [
      ["Ways out", "Chat turns reloading off for good now; the notice could also offer Hold Reloads."],
      ["Place", "Above the toolbar now; it could wait inside the chat panel."],
    ],
    keywords: "hmr vite webpack bun next live refresh warning",
  },
  {
    code: "N03",
    name: "Rejected Configuration Notice",
    description:
      "Says that a saved configuration has an error, so the stack still runs with the previous one. It names the file and line.",
    adjustments: [
      ["Reason", "It shows in full now; a long one could be folded."],
      ["Closing", "It stays until the file is fixed now; a button could hide it."],
    ],
    keywords: "manifest change not applied invalid toml error reload",
  },
  {
    code: "S01",
    name: "Services Panel",
    description: "The list behind the service dots: every service of the stack, its state, and buttons to restart it.",
    adjustments: [
      ["Grouping", "By repository and then by kind now; one plain list would be shorter."],
      ["Rows", "One line for each service now; a second line could show its address."],
    ],
    keywords: "popover status list processes stack",
  },
  {
    code: "S02",
    name: "Service Row",
    description:
      "One service: a state dot, its name and a restart button. A name with an arrow opens that service in a new window.",
    adjustments: [
      ["Restart button", "It always shows now; it could appear only under the pointer."],
      ["Details", "Name and state now; it could add the port or the running time."],
    ],
    keywords: "item line process link",
  },
  {
    code: "S03",
    name: "Repository Card",
    description: "Groups the services that run from one repository, below its name and a count of those that are up.",
    adjustments: [
      ["Folding", "Always open now; a card could fold while all its services are up."],
      ["Groups", "Applications and Services have headings now; the arrow on a name could be enough."],
    ],
    keywords: "box section folder group other",
  },
  {
    code: "S04",
    name: "Failed Service Row",
    description: "A service that is down: a red dot, a bold red name and a red restart button.",
    adjustments: [
      ["Position", "It keeps its place in the alphabet now; it could move to the top."],
      ["Reason", "None shows now; the row could give the exit code."],
    ],
    keywords: "down crashed exited stopped error",
  },
  {
    code: "S05",
    name: "Changed Service Row",
    description:
      "A running service whose files changed after it started. It gets an amber dot, a label and an amber restart button.",
    adjustments: [
      ["Label", "It says only that something changed now; it could count the files."],
      ["Restart", "You restart it yourself now; it could restart by itself after a pause."],
    ],
    keywords: "dirty stale needs restart outdated",
  },
  {
    code: "S06",
    name: "Restarting Service",
    description: "The arrow of a service spins and its dot turns into a spinning amber ring until it is healthy again.",
    adjustments: [
      ["Movement", "The dot and the arrow both spin now; one of them could stay still."],
      ["Progress", "Nothing tells how long it takes now; the row could count the seconds."],
    ],
    keywords: "spinner loading animation busy",
    clip: true,
  },
  {
    code: "S07",
    name: "External Label",
    description:
      "Marks a service that something else starts, such as a database. devhost watches its health, but can't restart it.",
    adjustments: [
      ["Position", "At the end of the row now, where others have a restart button; it could follow the name."],
      ["Form", "A word now; an icon would be shorter."],
    ],
    keywords: "unmanaged database tag badge docker",
  },
  {
    code: "S08",
    name: "Restart Buttons",
    description:
      "The foot of the Services panel. One button restarts the services that need it, the other the whole stack.",
    adjustments: [
      ["First button", "Without changed services it restarts the page's own service now; it could be hidden instead."],
      ["Safety", "Restart Stack acts at once now; it could ask first."],
    ],
    keywords: "restart changed restart stack footer shortcut recovery",
  },
  {
    code: "S09",
    name: "Stopped Services Button",
    description:
      "Sits at the top of the Services panel when only part of the stack was started. It counts the services left out.",
    adjustments: [["Place", "In the panel's title bar now; the stopped services could be a folded list at the end."]],
    keywords: "not started partial selection more",
  },
  {
    code: "S10",
    name: "Stopped Services List",
    description: "The services that were not started, each with a Start button. Running services keep running.",
    adjustments: [
      ["Starting", "One service at a time now; one button could start them all."],
      ["Explanation", "Always above the list now; it could be a hint on each button."],
    ],
    keywords: "not started launch start partial",
  },
  {
    code: "S11",
    name: "Service Exited Screen",
    description:
      "Covers the page when a service it needs has exited. It shows the last log lines and buttons to restart.",
    adjustments: [
      ["Coverage", "It hides the whole page now; part of the page could stay visible."],
      ["Restart Stack", "At the foot of the screen now; it could sit beside the other restart button."],
    ],
    keywords: "crash overlay dialog full screen error recovery died",
  },
  {
    code: "W01",
    name: "Worktrees Panel",
    description:
      "Lists the repository's checkouts and switches the stack to the one you choose. Search and action buttons stay visible while the list scrolls.",
    adjustments: [
      ["Search", "Below the list now; it could be above it."],
      ["Switching", "You choose and then confirm now; one click could do both."],
    ],
    keywords: "branch switcher picker git checkout selector popover",
  },
  {
    code: "W02",
    name: "Checkout Row",
    description: "One branch and its path. Labels mark the checkout that is running and the one in the configuration.",
    adjustments: [
      ["Second line", "The folder now; it could be the time of the last commit."],
      ["Long paths", "They lose their beginning now; they could lose their middle."],
    ],
    keywords: "worktree item radio branch option selected",
  },
  {
    code: "W03",
    name: "Checkout in Use",
    description:
      "Another stack already runs from this checkout, so it can't be chosen. Its label opens the reason, a link to that stack and a button to stop it.",
    adjustments: [
      ["Listing", "A taken checkout stays in the list now; it could be hidden."],
      ["Stop Stack", "It acts at once now; it could ask first, as it ends another stack."],
    ],
    keywords: "unavailable occupied taken owner conflict blocked",
  },
  {
    code: "W04",
    name: "Switching Checkout",
    description:
      "While the stack moves to another checkout, the buttons are disabled and a line says that it is restarting.",
    adjustments: [
      ["Progress", "One line for the whole switch now; it could name each service as it starts."],
      ["Closing", "You can close the panel during the switch now; it could close by itself at the end."],
    ],
    keywords: "loading progress changing branch busy animation",
    clip: true,
  },
  {
    code: "W05",
    name: "Failed Switch",
    description:
      "Explains why the stack could not run from the chosen checkout, and offers to retry or return to the configured one.",
    adjustments: [
      ["Reason", "One sentence now; it could include the last log lines."],
      ["Order", "Retry comes before the way back now; the way back could come first."],
    ],
    keywords: "error worktree did not start retry return",
  },
  {
    code: "L03",
    name: "Error Line",
    description: "A line a service wrote to standard error. A red bar and tinted background set it apart.",
    adjustments: [
      ["Extent", "The bar, the tint and the text are red now; the bar alone could mark it."],
      ["Longer errors", "Each line is marked by itself now; the lines of one error could be joined."],
    ],
    keywords: "stderr red log failure",
  },
  {
    code: "L05",
    name: "Logs Button",
    description: "The terminal icon in the toolbar opens live output from the stack's services.",
    adjustments: [
      ["Label", "An icon alone now; the word Logs could sit beside it."],
      ["Availability", "On by default; the manifest can turn it off."],
    ],
    keywords: "terminal stdout stderr output toolbar",
  },
  {
    code: "L06",
    name: "Service Logs Overlay",
    description:
      "Live service output fills the window. It follows new lines at the bottom and lets you scroll back through earlier output.",
    adjustments: [
      ["Size", "Fills the window now; it could open in a smaller panel."],
      ["Service names", "Every line has a label now; a filter could select one service."],
    ],
    keywords: "terminal console live output full screen scroll",
  },
  {
    code: "C01",
    name: "Chat Panel",
    description:
      "A conversation with a coding agent that works on this project. It opens in its small size, with the latest answer only.",
    adjustments: [
      ["Size", "It lies over the page now; the page could make room for it."],
      ["Content", "Only the latest answer shows now; your question could stay above it."],
    ],
    keywords: "agent assistant ai compact window codex claude",
  },
  {
    code: "C02",
    name: "Chat Title Bar",
    description:
      "Holds the name of the agent or what it is doing, and buttons for settings, size, side and closing. Drag it to move the panel.",
    adjustments: [
      ["Name", "The agent's name now; it could be the topic of the conversation."],
      ["Buttons", "Four icons now; size and side could move into a menu."],
    ],
    keywords: "header move drag expand collapse",
  },
  {
    code: "C03",
    name: "Message Box",
    description:
      "Where you write to the agent. It grows with the text and accepts pasted images. While the agent works, a square button stops it.",
    adjustments: [
      ["Height", "It grows with the text now; it could start with room for several lines."],
      ["Buttons", "Below the text now; they could be beside it."],
    ],
    keywords: "composer input textarea prompt send attachment",
  },
  {
    code: "C04",
    name: "Conversation Buttons",
    description: "Close this conversation, start another, or share the tab with the agent.",
    adjustments: [
      ["Labels", "Icons alone now; words would explain them without a hover."],
      ["Place", "Inside the message box now; closing and starting anew could be in the title bar."],
    ],
    keywords: "new chat end power trash delete share icons actions",
  },
  {
    code: "C05",
    name: "Expanded Chat",
    description: "The tall version of chat, with the whole conversation instead of the latest answer.",
    adjustments: [
      ["Height", "The top of the page stays free now; the panel could fill the whole side."],
      ["Width", "The same as the small size now; it could be wider for code."],
    ],
    keywords: "full large history thread messages",
  },
  {
    code: "C06",
    name: "Tool Calls",
    description:
      "The commands and edits the agent made, folded into one line with a count. Opening it lists each call.",
    adjustments: [
      ["Folding", "Finished calls are folded now; failed ones could stay open."],
      ["Names", "Each line gives the kind of tool now; it could give the command itself."],
    ],
    keywords: "commands actions steps group collapsed bash edits",
  },
  {
    code: "C07",
    name: "Chat Settings",
    description: "Chooses the agent, its model, and an earlier conversation to resume.",
    adjustments: [
      ["Form", "A dialog over the page now; the choices could be inside the chat panel."],
      ["Earlier conversations", "A drop-down list now; they could have a list of their own."],
    ],
    keywords: "model harness codex claude resume dialog options",
  },
  {
    code: "C08",
    name: "Chat Directory Switch",
    description:
      "Chooses whether the agent works on your project or on devhost itself. It shows only when devhost runs from its source code.",
    adjustments: [
      ["Place", "In the title bar now; it could be in Chat Settings."],
      ["Warning", "Both choices look alike when selected now; devhost could stand out."],
    ],
    keywords: "target project checkout toggle",
  },
  {
    code: "C09",
    name: "Delivery Status",
    description: "Appears when a message did not reach the agent right away, and says where it stands.",
    adjustments: [
      ["Place", "Above the conversation now; it could be beside the message."],
      ["Second thoughts", "It only informs now; a button could take the message back."],
    ],
    keywords: "queued waiting unconfirmed stopped sent",
  },
  {
    code: "C10",
    name: "Approval Request",
    description:
      "The agent asks before it changes a file or runs a command. It shows the change and buttons to allow or refuse it.",
    adjustments: [
      ["Place", "Above the conversation now; it could be at its end, near the message box."],
      ["Raw request", "Open at the top now; it could be folded below the change."],
    ],
    keywords: "permission allow deny accept decline diff confirm",
  },
  {
    code: "C11",
    name: "Agent Questions",
    description: "The agent offers answers to choose from, or a field for your own, and waits until you submit.",
    adjustments: [
      ["Submitting", "You choose and then submit now; a click on an answer could be enough."],
      ["Place", "Above the conversation now; it could follow the message that led to it."],
    ],
    keywords: "ask choice options input form",
  },
  {
    code: "C12",
    name: "Another Agent Prompt",
    description: "Warns that an agent you started elsewhere is already at work here, before chat starts a second one.",
    adjustments: [["Choices", "Start or cancel now; it could also open what the other agent is doing."]],
    keywords: "conflict start anyway running already warning",
  },
  {
    code: "C13",
    name: "Your Message",
    description: "What you wrote. The page context and instructions devhost sends along are folded beneath it.",
    adjustments: [
      ["Extras", "Two buttons below the text now; one could open both."],
      ["Width", "It leaves a margin on the left now; it could fill the panel."],
    ],
    keywords: "user bubble sent page context workflow instructions",
  },
  {
    code: "C14",
    name: "Chat Error",
    description: "Says that the conversation has ended, or a message could not be sent, and why.",
    adjustments: [
      ["Next step", "It gives only the reason now; a button could start a new conversation."],
      ["Place", "Below the title bar now; it could be at the end of the conversation."],
    ],
    keywords: "failed session exited alert problem",
  },
  {
    code: "C15",
    name: "Moving Chat",
    description:
      "Dragging the title bar places the panel anywhere on the page. The Move Chat button returns it to its corner.",
    adjustments: [
      ["Resting place", "The panel stays where you let go now; it could snap to the edges."],
      ["Size", "Dragging only moves it now; its edges could change its size."],
    ],
    keywords: "drag position float reposition animation",
    clip: true,
  },
  {
    code: "C16",
    name: "Reasoning",
    description: "What the agent thought on the way to its answer, folded into one line. A click opens it.",
    adjustments: [
      ["Frame", "It has a border now, unlike tool calls; the two could look alike."],
      ["Visibility", "It stays in the conversation now; it could go once the answer is there."],
    ],
    keywords: "thinking thoughts chain brain",
  },
  {
    code: "A01",
    name: "Annotation Tools",
    description:
      "Buttons at the top of the page while chat is open. They select elements or draw arrows, lines and boxes for the agent.",
    adjustments: [
      ["Place", "At the top of the window now; they could be in the chat panel."],
      ["Visibility", "They show whenever chat is open now; one button could bring them up."],
    ],
    keywords: "drawing toolbar select arrow line box undo markup",
  },
  {
    code: "A02",
    name: "Selection Hint",
    description: "Explains how to select elements while selection is on, and how to stop.",
    adjustments: [
      ["Place", "It follows the pointer now; it could stay below the tools."],
      ["Duration", "It shows until you finish now; it could go after the first element."],
    ],
    keywords: "help tip escape cancel instructions",
  },
  {
    code: "A03",
    name: "Element Outline",
    description: "Follows the pointer during selection and names the element a click would pick.",
    adjustments: [
      ["Name", "The kind of element and its text now; it could be the component."],
      ["Line", "Dashed now, unlike a selected element; a tint could make the same difference."],
    ],
    keywords: "highlight hover inspect picker border",
    note: "The hint beside the pointer is A02.",
  },
  {
    code: "A04",
    name: "Selected Element Marker",
    description:
      "A numbered outline on each element you picked. The agent sees the same number, so “#1” in a message means this element.",
    adjustments: [
      ["Number", "On the corner now; it could be inside the outline."],
      ["Tint", "The element is slightly tinted now; the outline alone would keep its colors true."],
    ],
    keywords: "badge marker number annotation picked",
  },
  {
    code: "A05",
    name: "Drawings",
    description: "Arrows, lines and boxes on top of the page, sent to the agent together with your message.",
    adjustments: [
      ["Numbers", "None show on the page now; each drawing could carry its number from the list."],
      ["Shapes", "Arrows, lines and boxes now; free strokes or text could be added."],
    ],
    keywords: "shapes arrow box line annotation markup canvas",
  },
  {
    code: "A06",
    name: "Page Context List",
    description: "What the next message will include: selected elements and drawings, each with a button to remove it.",
    adjustments: [
      ["Place", "Below the title bar now; it could be inside the message box."],
      ["Numbers", "Elements and drawings are counted separately now; they could share one count."],
    ],
    keywords: "chips attached elements remove selected",
  },
  {
    code: "A07",
    name: "Tab Sharing Buttons",
    description:
      "While the tab is shared, the camera decides whether the next message includes a picture of it. The screen button stops sharing.",
    adjustments: [
      ["Picture", "The camera is on once you share now; it could stay off until you want it."],
      ["Sign", "Only the crossed-out screen shows that the tab is shared now; the title bar could say so."],
    ],
    keywords: "screen capture camera snapshot screenshot share",
  },
  {
    code: "A08",
    name: "Share Screenshot",
    description: "Shows the picture of the tab before it is sent. Drag across it to send only that part.",
    adjustments: [
      ["Exact area", "Four fields give it in numbers now; dragging alone would be simpler."],
      ["Asking", "It asks before each picture now; it could remember the last area."],
    ],
    keywords: "crop area dialog snapshot whole tab",
  },
  {
    code: "A09",
    name: "Drawing an Arrow",
    description: "The arrow follows the pointer from the press to the release, and stays where you let go.",
    adjustments: [
      ["Shape", "The arrow is straight now; it could bend around things."],
      ["Preview", "It looks finished from the start now; it could be fainter until you let go."],
    ],
    keywords: "draw drag shape animation",
    clip: true,
  },
  {
    code: "E01",
    name: "Config Editor",
    description:
      "Edits the configuration of the stack in the page. Saving applies the change without a restart of devhost.",
    adjustments: [
      ["Place", "It covers the page now; it could sit beside it."],
      ["Files", "A list in the title bar now; each file could have a tab."],
    ],
    keywords: "manifest toml settings window code",
  },
  {
    code: "E02",
    name: "Problem Mark",
    description:
      "A red dot beside the line and an underline mark a value devhost would refuse. Pointing at either tells you why, and so does the list at the foot of the editor.",
    adjustments: [
      ["Reason", "It shows under the pointer and at the foot of the editor now; it could stay beside the line."],
      ["Timing", "The mark comes after a pause in typing now; it could wait until you save."],
    ],
    keywords: "validation error lint squiggle invalid",
  },
  {
    code: "E03",
    name: "Suggestions",
    description: "Lists the settings that are valid at the cursor while you type.",
    adjustments: [
      ["Trigger", "They appear as you type now; they could wait for a key."],
      ["Explanation", "Names alone now; each could say what it does."],
    ],
    keywords: "autocomplete completion intellisense keys",
  },
  {
    code: "E04",
    name: "Changed File Warning",
    description:
      "Appears when the file was changed by something else since you opened it. Loading the version on disk discards your unsaved edits.",
    adjustments: [["Ways out", "You load the file from disk now; the notice could also compare both versions."]],
    keywords: "conflict disk overwrite load save",
  },
  {
    code: "E05",
    name: "Component Menu",
    description:
      "Alt and a right click on the page list the components under the pointer. Choosing one opens its source in your editor.",
    adjustments: [
      ["Properties", "The names of all properties show now; they could be left out."],
      ["Order", "The innermost component comes first now; the outermost could."],
    ],
    keywords: "react source open editor context right click",
  },
  {
    code: "E06",
    name: "Component Highlight",
    description: "Marks the part of the page that belongs to the code at the cursor in your editor.",
    adjustments: [
      ["Name", "None shows now; it could have a tag with the component's name."],
      ["Scrolling", "The page stays where it is now; it could scroll to the part."],
    ],
    keywords: "react highlight neovim cursor cyan",
  },
  {
    code: "P01",
    name: "Starting Page",
    description: "Shown in place of a service that isn't ready. It opens the service by itself once that is healthy.",
    adjustments: [
      ["Wait", "It says that it waits now; it could count the seconds."],
      ["Logs", "They are open from the start now; they could be folded until something fails."],
    ],
    keywords: "loading waiting recovery boot",
  },
  {
    code: "P02",
    name: "Recovery Page",
    description:
      "Shown in place of a service that failed or exited. It has the reason, a restart button and the latest logs.",
    adjustments: [
      ["Order", "The button comes before the logs now; the last error could come first."],
      ["Restart", "It restarts one service now; a second button could restart the stack."],
    ],
    keywords: "failed exited 503 restart error crashed",
  },
  {
    code: "P03",
    name: "Recent Logs",
    description: "The last lines the service wrote, with the newest at the bottom. The title above folds them away.",
    adjustments: [
      ["Errors", "Every line looks the same now; errors could stand out."],
      ["Length", "A long log scrolls inside the page now; it could fill the rest of the window."],
    ],
    keywords: "output console terminal recovery",
  },
  {
    code: "P04",
    name: "Checkout Picker",
    description: "On the recovery page, moves the stack to another checkout when the current one doesn't start.",
    adjustments: [
      ["Choice", "A drop-down list now; rows could show every checkout at once."],
      ["Other stacks", "Each has a card with its details now; one line could be enough."],
    ],
    keywords: "worktree switch branch select recovery",
  },
  {
    code: "P05",
    name: "Unknown Address Page",
    description: "Shown for an address no running stack uses. It lists the addresses that work.",
    adjustments: [
      ["Order", "All addresses are listed alike now; the one most like yours could come first."],
      ["Names", "Addresses alone now; each could have the name of its stack."],
    ],
    keywords: "404 not found route hostname active missing",
  },
  {
    code: "P06",
    name: "Unavailable Page",
    description: "Shown when an address belongs to a stack that no longer answers.",
    adjustments: [
      ["Next step", "It says what may have happened now; it could give the command that starts the stack."],
    ],
    keywords: "502 connection gone stopped unreachable",
  },
  {
    code: "P07",
    name: "Stack Directory",
    description: "Lists every running stack on the machine, with totals and a filter.",
    adjustments: [
      ["Updates", "You refresh it yourself now; it could follow changes live."],
      ["Filter", "It applies after a click now; it could apply as you type."],
    ],
    keywords: "running stacks home index list overview",
  },
  {
    code: "P08",
    name: "Stack Card",
    description: "One running stack: its directory, and a table of services with their state and addresses.",
    adjustments: [
      ["Folders", "Each service shows its folder now; the stack's folder could be enough."],
      ["Actions", "It only informs now; a button could stop the stack."],
    ],
    keywords: "services table urls status pid",
  },
  {
    code: "P09",
    name: "Stack Configuration",
    description: "Folded at the foot of a stack card. It shows the files that configure the stack.",
    adjustments: [
      ["Folding", "Every file is folded at first now; the main one could be open."],
      ["Editing", "It is read only now; it could open the config editor."],
    ],
    keywords: "manifest files toml source contents",
  },
  {
    code: "P10",
    name: "Unanswered Stack Card",
    description: "A stack that is listed but did not answer, with the reason and what to try.",
    adjustments: [
      ["Retry", "You refresh the whole page now; the card could have a button of its own."],
      ["Cause", "It follows the advice now; it could come first."],
    ],
    keywords: "error unavailable details timeout",
  },
  {
    code: "P11",
    name: "Empty Stack Directory",
    description: "What the directory shows when nothing runs.",
    adjustments: [
      ["Filter", "The field stays now; it could go while there is nothing to search."],
      ["Advice", "One sentence now; it could list projects you ran before."],
    ],
    keywords: "no stacks running blank nothing",
  },
  {
    code: "P12",
    name: "Directory Listing",
    description: "The files in a folder that devhost serves and that has no page of its own.",
    adjustments: [
      ["Details", "Names alone now; sizes and dates could be added."],
      ["Layout", "One wide row for each file now; columns would fit more."],
    ],
    keywords: "folder files index browse",
  },
  {
    code: "P13",
    name: "Breadcrumbs",
    description: "The path from the served folder to this file. Each part opens its folder.",
    adjustments: [["Long paths", "Every folder shows now; those in the middle could be left out."]],
    keywords: "navigation path parent folder",
  },
  {
    code: "P14",
    name: "Markdown Page",
    description: "A Markdown file shown as a formatted page, in the light or dark theme of your system.",
    adjustments: [
      ["Contents", "The text alone now; a list of its headings could stand beside it."],
      ["Text width", "It fills the page now; shorter lines would be easier to read."],
    ],
    keywords: "document readme rendered github md",
  },
  {
    code: "P15",
    name: "Front Matter Table",
    description: "The settings at the top of a Markdown file, shown as a table above the text.",
    adjustments: [
      ["Direction", "Names run across the top now; they could run down the side."],
      ["Folding", "It is always open now; it could start folded."],
    ],
    keywords: "yaml metadata properties header",
  },
  {
    code: "P16",
    name: "Source Switch",
    description: "Changes between the formatted page and its Markdown text. Later pages keep your choice.",
    adjustments: [
      ["Views", "One or the other now; both could stand side by side."],
      ["Place", "Beside the breadcrumbs now; it could stay in view while you scroll."],
    ],
    keywords: "raw toggle view code markdown button",
  },
  {
    code: "P17",
    name: "Agent Activity Page",
    description: "Shows live what the agents in a checkout do. Pick one on the left to follow its conversation.",
    adjustments: [
      ["Following", "It shows the agent that acted last until you choose one now; it could stay with the first."],
      ["Answering", "It only shows now; it could let you answer an approval."],
    ],
    keywords: "watch monitor live claude codex session",
  },
  {
    code: "P18",
    name: "Agent List",
    description: "The agents that are at work or were a moment ago, each with its state.",
    adjustments: [
      ["Dots", "Each agent has a color of its own now; the color could show its state."],
      ["Details", "Name and state now; it could add the folder it works in."],
    ],
    keywords: "sessions sidebar working waiting idle",
  },
  {
    code: "P19",
    name: "Agent Step",
    description: "One command or edit in an agent's conversation. It opens to show what went in and came out.",
    adjustments: [
      ["Input", "It shows as raw data now; it could be the plain command."],
      ["Folding", "Steps start folded now; failed ones could start open."],
    ],
    keywords: "tool call bash command result output",
  },
  {
    code: "P20",
    name: "Idle Shutdown Page",
    description:
      "Shows the idle timeout and a timeline of the last activity and shutdown. Restart opens the same URL once the stack is ready.",
    adjustments: [
      ["Timing", "The last activity and shutdown times use your browser's time zone."],
      ["Restart", "You can retry from the page if a service fails to start."],
    ],
    keywords: "stack timeout timed out idle shutdown restart inactivity",
  },
];
