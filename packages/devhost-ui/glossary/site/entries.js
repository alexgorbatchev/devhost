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
export const retired = [];

export const entries = [
  {
    code: "T01",
    name: "Toolbar",
    description:
      "The bar devhost adds to every page it serves. It sits in a corner of the window and splits into segments: the stack, its services, the branch, the machine's load, tools and chat.",
    adjustments: [
      ["Segment order", "Which controls come first and which wrap onto a second row on a narrow window."],
      ["Corner", "Which corner of the window it sits in."],
    ],
    keywords: "devtools bar strip dock widget",
  },
  {
    code: "T02",
    name: "Stack Name",
    description:
      "The “dh” mark and the name of the running stack, at the start of the toolbar. Clicking it collapses the toolbar.",
    adjustments: [
      ["Longest name", "How much of a long name shows before it is cut."],
      ["Mark", "The size and colors of the “dh” square."],
    ],
    keywords: "project title logo collapse button",
  },
  {
    code: "T03",
    name: "Collapsed Toolbar",
    description:
      "What remains after a click on the stack name: the “dh” mark and one dot with the worst state of all services.",
    adjustments: [
      ["Dot color", "Green when all is well, amber after changes, red when a service is down."],
      ["Contents", "Which facts stay in sight while the toolbar is out of the way."],
    ],
    keywords: "minimized hidden folded health indicator status dot",
  },
  {
    code: "T04",
    name: "Service Health",
    description: "One dot for each service and a count of those that are up. It opens the Services panel.",
    adjustments: [
      ["Dot spacing", "How much room a stack of many services takes."],
      ["Count", "The “4/4” beside the dots."],
    ],
    keywords: "status indicator lights up down button",
  },
  {
    code: "T05",
    name: "Changed Services Badge",
    description:
      "Appears beside the dots when files of running services changed since they started. The round arrow next to it restarts just those services.",
    adjustments: [
      ["Wording", "The number and the word “changed”."],
      ["Badge color", "How strongly it asks for a restart."],
    ],
    keywords: "dirty stale restart needed watch warning",
  },
  {
    code: "T06",
    name: "Worktree Button",
    description:
      "The fork icon and the branch the stack runs from. It turns red when a checkout can't be used, and opens the Worktrees panel.",
    adjustments: [
      ["Branch name length", "How much of a long branch name shows."],
      ["Error color", "How a missing checkout or failed switch stands out."],
    ],
    keywords: "git branch checkout fork",
  },
  {
    code: "T07",
    name: "Resource Readouts",
    description: "How much of the machine's processor, memory and disk is in use. High values change color.",
    adjustments: [
      ["Thresholds", "The percentage at which a value turns amber or red."],
      ["Readouts", "Which of the three show, and in what order."],
    ],
    keywords: "cpu memory ram disk usage percent meter monitor",
  },
  {
    code: "T08",
    name: "Config Button",
    description: "Opens the config editor. It shows only when the editor is turned on for the project.",
    adjustments: [
      ["Label", "The word on the button."],
      ["Rejected state", "How it looks after devhost refuses a change."],
    ],
    keywords: "settings manifest configuration edit toml",
  },
  {
    code: "T09",
    name: "Third-Party Devtools Buttons",
    description:
      "One button for each supported inspector the page itself contains, such as TanStack Query. It opens that inspector.",
    adjustments: [
      ["Labels", "The short name of each inspector."],
      ["Active state", "How an open inspector is marked."],
    ],
    keywords: "external launchers tanstack query router redux vue jotai form inspector",
  },
  {
    code: "T10",
    name: "Running Agents",
    description:
      "A button that counts the coding agents at work in this checkout, with a list of what each is doing. The list includes agents that were started elsewhere.",
    adjustments: [
      ["Order", "Which agent comes first."],
      ["State colors", "How an agent that waits for you stands out."],
    ],
    keywords: "claude codex sessions activity list working waiting idle",
  },
  {
    code: "T11",
    name: "Hold Reloads",
    description:
      "A switch that stops scripts, such as a dev server, from reloading the page. It is highlighted while on.",
    adjustments: [
      ["On state", "How clearly it shows that reloads are held."],
      ["Label", "The words on the switch."],
    ],
    keywords: "disable reload hot refresh pause toggle live",
  },
  {
    code: "T12",
    name: "Chat Button",
    description: "Opens and closes chat with a coding agent. Its icon spins while the agent works.",
    adjustments: [
      ["Busy icon", "What shows that the agent is at work."],
      ["Position", "Its place at the end of the toolbar."],
    ],
    keywords: "agent assistant ai message conversation",
  },
  {
    code: "N01",
    name: "Reload Blocked Notice",
    description: "Appears next to the toolbar when Hold Reloads stopped a reload. It offers to reload now.",
    adjustments: [
      ["Buttons", "What you can do about the blocked reload."],
      ["Prominence", "How strongly it interrupts your work."],
    ],
    keywords: "held refresh message alert banner",
  },
  {
    code: "N02",
    name: "Hot Reloading Notice",
    description: "Points out that the page's dev server reloads it by itself. A button asks chat to turn that off.",
    adjustments: [
      ["Wording", "How it explains why reloading gets in the way."],
      ["Dismissal", "Whether and when it comes back."],
    ],
    keywords: "hmr vite webpack bun next live refresh warning",
  },
  {
    code: "N03",
    name: "Rejected Configuration Notice",
    description:
      "Says that a saved configuration has an error, so the stack still runs with the previous one. It names the file and line.",
    adjustments: [
      ["Error length", "How much of the reason shows."],
      ["Buttons", "Shortcuts such as Edit or Copy."],
    ],
    keywords: "manifest change not applied invalid toml error reload",
  },
  {
    code: "S01",
    name: "Services Panel",
    description: "The list behind the service dots: every service of the stack, its state, and buttons to restart it.",
    adjustments: [
      ["Width", "How much room long names get."],
      ["Density", "How closely the rows are packed."],
    ],
    keywords: "popover status list processes stack",
  },
  {
    code: "S02",
    name: "Service Row",
    description:
      "One service: a state dot, its name and a restart button. A name with an arrow opens that service in a new window.",
    adjustments: [
      ["Row height", "How many services fit without scrolling."],
      ["Restart button", "Whether it always shows or only on hover."],
    ],
    keywords: "item line process link",
  },
  {
    code: "S03",
    name: "Repository Card",
    description: "Groups the services that run from one repository, below its name and a count of those that are up.",
    adjustments: [
      ["Heading", "The shade and size of the card's title bar."],
      ["Group labels", "The words Applications and Services above the rows."],
    ],
    keywords: "box section folder group other",
  },
  {
    code: "S04",
    name: "Failed Service Row",
    description: "A service that is down: a red dot, a bold red name and a red restart button.",
    adjustments: [
      ["Emphasis", "How far the row stands out from healthy ones."],
      ["Details", "Whether the exit code or last error shows."],
    ],
    keywords: "down crashed exited stopped error",
  },
  {
    code: "S05",
    name: "Changed Service Row",
    description:
      "A running service whose files changed after it started. It gets an amber dot, a label and an amber restart button.",
    adjustments: [
      ["Label", "The word “changed”."],
      ["Color", "How urgent the row looks beside a failed one."],
    ],
    keywords: "dirty stale needs restart outdated",
  },
  {
    code: "S06",
    name: "Restarting Service",
    description: "The arrow of a service spins and its dot turns into a spinning amber ring until it is healthy again.",
    adjustments: [
      ["Speed", "How fast the arrow and the ring turn."],
      ["Ring", "Its color and thickness while the service restarts."],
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
      ["Wording", "The word “external”."],
      ["Weight", "How visible the label is beside the name."],
    ],
    keywords: "unmanaged database tag badge docker",
  },
  {
    code: "S08",
    name: "Restart Buttons",
    description:
      "The foot of the Services panel. One button restarts the services that need it, the other the whole stack.",
    adjustments: [
      ["Labels", "The words on both buttons and the shortcut shown."],
      ["Emphasis", "Which of the two stands out."],
    ],
    keywords: "restart changed restart stack footer shortcut recovery",
  },
  {
    code: "S09",
    name: "Stopped Services Button",
    description:
      "Sits at the top of the Services panel when only part of the stack was started. It counts the services left out.",
    adjustments: [
      ["Position", "Its place in the panel's title bar."],
      ["Wording", "How it names and counts them."],
    ],
    keywords: "not started partial selection more",
  },
  {
    code: "S10",
    name: "Stopped Services List",
    description: "The services that were not started, each with a Start button. Running services keep running.",
    adjustments: [
      ["Explanation", "The sentence above the list."],
      ["Start button", "Its size and wording."],
    ],
    keywords: "not started launch start partial",
  },
  {
    code: "S11",
    name: "Service Exited Screen",
    description:
      "Covers the page when a service it needs has exited. It shows the last log lines and buttons to restart.",
    adjustments: [
      ["Log height", "How many of the last lines show."],
      ["Coverage", "Whether it hides the page or leaves part of it visible."],
    ],
    keywords: "crash overlay dialog full screen error recovery died",
  },
  {
    code: "W01",
    name: "Worktrees Panel",
    description: "Lists the checkouts of the repository and switches the whole stack to the one you choose.",
    adjustments: [
      ["Height", "How many checkouts show before the list scrolls."],
      ["Search", "The field for finding a branch or path."],
    ],
    keywords: "branch switcher picker git checkout selector popover",
  },
  {
    code: "W02",
    name: "Checkout Row",
    description: "One branch and its path. Labels mark the checkout that is running and the one in the configuration.",
    adjustments: [
      ["Path", "How much of a long path shows, and which end is cut."],
      ["Labels", "The words “running” and “configured”."],
    ],
    keywords: "worktree item radio branch option selected",
  },
  {
    code: "W03",
    name: "Checkout in Use",
    description:
      "Another stack already runs from this checkout, so it can't be chosen. Its label opens the reason, a link to that stack and a button to stop it.",
    adjustments: [
      ["Label", "The words “in use” and “unavailable”."],
      ["Stop button", "How cautious it looks, as it ends another stack."],
    ],
    keywords: "unavailable occupied taken owner conflict blocked",
  },
  {
    code: "W04",
    name: "Switching Checkout",
    description:
      "While the stack moves to another checkout, the buttons are disabled and a line says that it is restarting.",
    adjustments: [
      ["Progress line", "Its wording and spinner."],
      ["Buttons", "Which stay usable during the switch."],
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
      ["Message", "How much of the reason shows."],
      ["Buttons", "Which way out comes first."],
    ],
    keywords: "error worktree did not start retry return",
  },
  {
    code: "L01",
    name: "Log Strip",
    description:
      "The narrow column at the edge of the window. Each stroke is one line of the stack's output; errors are red.",
    adjustments: [
      ["Width", "How much of the page's edge it takes."],
      ["Stroke height", "How far back the visible history goes."],
    ],
    keywords: "minimap logs sidebar output console",
  },
  {
    code: "L02",
    name: "Log Preview",
    description: "Shows the lines under the pointer at full size, with the service each one came from.",
    adjustments: [
      ["Lines", "How many show at once."],
      ["Width", "Where long lines are cut."],
    ],
    keywords: "tooltip popup output zoom magnifier console",
  },
  {
    code: "L03",
    name: "Error Line",
    description: "A line a service wrote to its error output. A red bar and tint set it apart from ordinary output.",
    adjustments: [
      ["Tint", "How strong the red background is."],
      ["Text color", "Whether only the edge or the whole line is red."],
    ],
    keywords: "stderr red log failure",
  },
  {
    code: "L04",
    name: "Log Strip Opening",
    description: "The strip widens as the pointer enters it, and the preview follows the pointer up and down.",
    adjustments: [
      ["Speed", "How quickly the strip widens."],
      ["Open width", "How wide it grows."],
    ],
    keywords: "minimap hover expand animation scrub",
    clip: true,
  },
  {
    code: "C01",
    name: "Chat Panel",
    description:
      "A conversation with a coding agent that works on this project. It opens in its small size, with the latest answer only.",
    adjustments: [
      ["Size", "How much of the page it covers."],
      ["Side", "Whether it docks left or right."],
    ],
    keywords: "agent assistant ai compact window codex claude",
  },
  {
    code: "C02",
    name: "Chat Title Bar",
    description:
      "Holds the name of the agent or what it is doing, and buttons for settings, size, side and closing. Drag it to move the panel.",
    adjustments: [
      ["Buttons", "Which ones show, and in what order."],
      ["Height", "How much room it takes from the conversation."],
    ],
    keywords: "header move drag expand collapse",
  },
  {
    code: "C03",
    name: "Message Box",
    description: "Where you write to the agent. It grows with the text and accepts pasted images.",
    adjustments: [
      ["Height", "How many lines show before it scrolls."],
      ["Placeholder", "The words in the empty box."],
    ],
    keywords: "composer input textarea prompt send attachment",
  },
  {
    code: "C04",
    name: "Conversation Buttons",
    description: "Close this conversation, start another, or share the tab with the agent.",
    adjustments: [
      ["Order", "Which button is nearest to Send."],
      ["Labels", "Icons only, or icons with words."],
    ],
    keywords: "new chat end power trash delete share icons actions",
  },
  {
    code: "C05",
    name: "Expanded Chat",
    description: "The tall version of chat, with the whole conversation instead of the latest answer.",
    adjustments: [
      ["Height", "How far it reaches up the page."],
      ["Message spacing", "How much of the conversation fits."],
    ],
    keywords: "full large history thread messages",
  },
  {
    code: "C06",
    name: "Tool Calls",
    description:
      "The commands and edits the agent made, folded into one line with a count. Opening it lists each call.",
    adjustments: [
      ["Folding", "Whether calls start open or closed."],
      ["Detail", "How much of each command shows."],
    ],
    keywords: "commands actions steps group collapsed bash edits",
  },
  {
    code: "C07",
    name: "Chat Settings",
    description: "Chooses the agent, its model, and an earlier conversation to resume.",
    adjustments: [
      ["Fields", "Which choices are offered."],
      ["Order", "Which choice comes first."],
    ],
    keywords: "model harness codex claude resume dialog options",
  },
  {
    code: "C08",
    name: "Chat Directory Switch",
    description:
      "Chooses whether the agent works on your project or on devhost itself. It shows only when devhost runs from its source code.",
    adjustments: [
      ["Labels", "The two names."],
      ["Warning", "How clear it is that devhost is selected."],
    ],
    keywords: "target project checkout toggle",
  },
  {
    code: "C09",
    name: "Delivery Status",
    description: "Appears when a message did not reach the agent right away, and says where it stands.",
    adjustments: [
      ["Wording", "How it describes a queued or unconfirmed message."],
      ["Position", "How close it is to the message."],
    ],
    keywords: "queued waiting unconfirmed stopped sent",
  },
  {
    code: "C10",
    name: "Approval Request",
    description:
      "The agent asks before it changes a file or runs a command. It shows the change and buttons to allow or refuse it.",
    adjustments: [
      ["Change height", "How much of a long change shows."],
      ["Buttons", "Their order and which one stands out."],
    ],
    keywords: "permission allow deny accept decline diff confirm",
  },
  {
    code: "C11",
    name: "Agent Questions",
    description: "The agent offers answers to choose from, or a field for your own, and waits until you submit.",
    adjustments: [
      ["Answers", "How much room each one and its explanation take."],
      ["Own answer", "Whether the text field shows at once."],
    ],
    keywords: "ask choice options input form",
  },
  {
    code: "C12",
    name: "Another Agent Prompt",
    description: "Warns that an agent you started elsewhere is already at work here, before chat starts a second one.",
    adjustments: [
      ["Wording", "How it names the other agent and what it is doing."],
      ["Buttons", "The words Start Anyway and Cancel."],
    ],
    keywords: "conflict start anyway running already warning",
  },
  {
    code: "C13",
    name: "Your Message",
    description: "What you wrote. The page context and instructions devhost sends along are folded beneath it.",
    adjustments: [
      ["Bubble", "Its color and width."],
      ["Folded parts", "Whether they show at all."],
    ],
    keywords: "user bubble sent page context workflow instructions",
  },
  {
    code: "C14",
    name: "Chat Error",
    description: "Says that the conversation has ended, or a message could not be sent, and why.",
    adjustments: [
      ["Color", "How alarming it looks."],
      ["Length", "How much of a long reason shows."],
    ],
    keywords: "failed session exited alert problem",
  },
  {
    code: "C15",
    name: "Moving Chat",
    description:
      "Dragging the title bar places the panel anywhere on the page. The Move Chat button returns it to its corner.",
    adjustments: [
      ["Limits", "How near to the window's edge it can go."],
      ["Handle", "Which part of the panel can be dragged."],
    ],
    keywords: "drag position float reposition animation",
    clip: true,
  },
  {
    code: "A01",
    name: "Annotation Tools",
    description:
      "Buttons at the top of the page while chat is open. They select elements or draw arrows, lines and boxes for the agent.",
    adjustments: [
      ["Position", "Where they sit above the page."],
      ["Tools", "Which ones are offered, and in what order."],
    ],
    keywords: "drawing toolbar select arrow line box undo markup",
  },
  {
    code: "A02",
    name: "Selection Hint",
    description: "Explains how to select elements while selection is on, and how to stop.",
    adjustments: [
      ["Wording", "The instructions and keys it names."],
      ["Position", "Where it sits so that it doesn't cover the page."],
    ],
    keywords: "help tip escape cancel instructions",
  },
  {
    code: "A03",
    name: "Element Outline",
    description: "Follows the pointer during selection and names the element a click would pick.",
    adjustments: [
      ["Color", "The outline and the tint inside it."],
      ["Label", "What the tag says about the element."],
    ],
    keywords: "highlight hover inspect picker border",
  },
  {
    code: "A04",
    name: "Selected Element Marker",
    description:
      "A numbered outline on each element you picked. The agent sees the same number, so “#1” in a message means this element.",
    adjustments: [
      ["Number", "Its size and corner."],
      ["Outline", "How thick and how bright it is."],
    ],
    keywords: "badge marker number annotation picked",
  },
  {
    code: "A05",
    name: "Drawings",
    description: "Arrows, lines and boxes on top of the page, sent to the agent together with your message.",
    adjustments: [
      ["Color", "How well they show on light and dark pages."],
      ["Thickness", "The weight of the strokes."],
    ],
    keywords: "shapes arrow box line annotation markup canvas",
  },
  {
    code: "A06",
    name: "Page Context List",
    description: "What the next message will include: selected elements and drawings, each with a button to remove it.",
    adjustments: [
      ["Position", "Its place between the title bar and the conversation."],
      ["Item labels", "How each element and drawing is named."],
    ],
    keywords: "chips attached elements remove selected",
  },
  {
    code: "A07",
    name: "Tab Sharing Buttons",
    description:
      "While the tab is shared, the camera decides whether the next message includes a picture of it. The screen button stops sharing.",
    adjustments: [
      ["On state", "How clearly it shows that the tab is shared."],
      ["Order", "Their place among the conversation buttons."],
    ],
    keywords: "screen capture camera snapshot screenshot share",
  },
  {
    code: "A08",
    name: "Share Screenshot",
    description: "Shows the picture of the tab before it is sent. Drag across it to send only that part.",
    adjustments: [
      ["Selection", "How the chosen area stands out from the rest."],
      ["Buttons", "The words, and which choice stands out."],
    ],
    keywords: "crop area dialog snapshot whole tab",
  },
  {
    code: "A09",
    name: "Drawing an Arrow",
    description: "The arrow follows the pointer from the press to the release, and stays where you let go.",
    adjustments: [
      ["Head", "The size and shape of the point."],
      ["Preview", "How the unfinished arrow looks."],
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
      ["Size", "How much of the window it takes."],
      ["Text size", "How many lines of the file show."],
    ],
    keywords: "manifest toml settings window code",
  },
  {
    code: "E02",
    name: "Problem Mark",
    description:
      "A red dot beside the line and an underline mark a value devhost would refuse. Pointing at either tells you why.",
    adjustments: [
      ["Underline", "Its color and style."],
      ["Timing", "How soon a mark appears after typing."],
    ],
    keywords: "validation error lint squiggle invalid",
  },
  {
    code: "E03",
    name: "Suggestions",
    description: "Lists the settings that are valid at the cursor while you type.",
    adjustments: [
      ["Trigger", "Whether they appear by themselves or on request."],
      ["Order", "Which settings come first."],
    ],
    keywords: "autocomplete completion intellisense keys",
  },
  {
    code: "E04",
    name: "Changed File Warning",
    description:
      "Appears when the file was changed by something else since you opened it. Loading the version on disk discards your unsaved edits.",
    adjustments: [
      ["Wording", "How it explains what will be lost."],
      ["Buttons", "Which ways forward it offers."],
    ],
    keywords: "conflict disk overwrite load save",
  },
  {
    code: "E05",
    name: "Component Menu",
    description:
      "Alt and a right click on the page list the components under the pointer. Choosing one opens its source in your editor.",
    adjustments: [
      ["Order", "Whether the innermost component comes first."],
      ["Details", "Whether files and properties show beside the names."],
    ],
    keywords: "react source open editor context right click",
  },
  {
    code: "E06",
    name: "Component Highlight",
    description: "Marks the part of the page that belongs to the code at the cursor in your editor.",
    adjustments: [
      ["Color", "Its outline, which differs from a selected element."],
      ["Tint", "How much it covers the page."],
    ],
    keywords: "react highlight neovim cursor cyan",
  },
  {
    code: "P01",
    name: "Starting Page",
    description: "Shown in place of a service that isn't ready. It opens the service by itself once that is healthy.",
    adjustments: [
      ["Message", "What it says about the wait."],
      ["Logs", "Whether the service's output shows during startup."],
    ],
    keywords: "loading waiting recovery boot",
  },
  {
    code: "P02",
    name: "Recovery Page",
    description:
      "Shown in place of a service that failed or exited. It has the reason, a restart button and the latest logs.",
    adjustments: [
      ["Order", "What comes first: the reason, the button or the logs."],
      ["Message", "How much of the cause it explains."],
    ],
    keywords: "failed exited 503 restart error crashed",
  },
  {
    code: "P03",
    name: "Recent Logs",
    description: "The last lines the service wrote, with the newest at the bottom. The title above folds them away.",
    adjustments: [
      ["Height", "How many lines show before it scrolls."],
      ["Text size", "How much of a long line fits."],
    ],
    keywords: "output console terminal recovery",
  },
  {
    code: "P04",
    name: "Checkout Picker",
    description: "On the recovery page, moves the stack to another checkout when the current one doesn't start.",
    adjustments: [
      ["Labels", "How each branch and path is written."],
      ["Other stacks", "How much it says about a checkout that is in use."],
    ],
    keywords: "worktree switch branch select recovery",
  },
  {
    code: "P05",
    name: "Unknown Address Page",
    description: "Shown for an address no running stack uses. It lists the addresses that work.",
    adjustments: [
      ["List", "How the addresses are ordered and grouped."],
      ["Message", "What it suggests to do next."],
    ],
    keywords: "404 not found route hostname active missing",
  },
  {
    code: "P06",
    name: "Unavailable Page",
    description: "Shown when an address belongs to a stack that no longer answers.",
    adjustments: [
      ["Message", "How it explains what may have happened."],
      ["Next step", "Whether it says how to start the stack."],
    ],
    keywords: "502 connection gone stopped unreachable",
  },
  {
    code: "P07",
    name: "Stack Directory",
    description: "Lists every running stack on the machine, with totals and a filter.",
    adjustments: [
      ["Order", "How the stacks are sorted."],
      ["Filter", "What it searches."],
    ],
    keywords: "running stacks home index list overview",
  },
  {
    code: "P08",
    name: "Stack Card",
    description: "One running stack: its directory, and a table of services with their state and addresses.",
    adjustments: [
      ["Columns", "Which facts each service shows."],
      ["Density", "How many services fit on the screen."],
    ],
    keywords: "services table urls status pid",
  },
  {
    code: "P09",
    name: "Stack Configuration",
    description: "Folded at the foot of a stack card. It shows the files that configure the stack.",
    adjustments: [
      ["Folding", "Whether the first file starts open."],
      ["Height", "How much of a long file shows."],
    ],
    keywords: "manifest files toml source contents",
  },
  {
    code: "P10",
    name: "Unanswered Stack Card",
    description: "A stack that is listed but did not answer, with the reason and what to try.",
    adjustments: [
      ["Advice", "The steps it suggests."],
      ["Emphasis", "How far it stands out from healthy stacks."],
    ],
    keywords: "error unavailable details timeout",
  },
  {
    code: "P11",
    name: "Empty Stack Directory",
    description: "What the directory shows when nothing runs.",
    adjustments: [
      ["Advice", "How it tells you to start a stack."],
      ["Filter", "Whether the search field shows with nothing to search."],
    ],
    keywords: "no stacks running blank nothing",
  },
  {
    code: "P12",
    name: "Directory Listing",
    description: "The files in a folder that devhost serves and that has no page of its own.",
    adjustments: [
      ["Row height", "How many files fit on the screen."],
      ["Details", "Whether dates and sizes show."],
    ],
    keywords: "folder files index browse",
  },
  {
    code: "P13",
    name: "Breadcrumbs",
    description: "The path from the served folder to this file. Each part opens its folder.",
    adjustments: [
      ["Separator", "The sign between the parts."],
      ["Long paths", "Which parts are left out when space runs short."],
    ],
    keywords: "navigation path parent folder",
  },
  {
    code: "P14",
    name: "Markdown Page",
    description: "A Markdown file shown as a formatted page, in the light or dark theme of your system.",
    adjustments: [
      ["Text width", "How long the lines are."],
      ["Heading size", "How strongly sections stand out."],
    ],
    keywords: "document readme rendered github md",
  },
  {
    code: "P15",
    name: "Front Matter Table",
    description: "The settings at the top of a Markdown file, shown as a table above the text.",
    adjustments: [
      ["Direction", "Whether names run across the top or down the side."],
      ["Visibility", "Whether the table starts folded."],
    ],
    keywords: "yaml metadata properties header",
  },
  {
    code: "P16",
    name: "Source Switch",
    description: "Changes between the formatted page and its Markdown text. Later pages keep your choice.",
    adjustments: [
      ["Label", "The words Show source and Show rendered."],
      ["Position", "Its place beside the breadcrumbs."],
    ],
    keywords: "raw toggle view code markdown button",
  },
  {
    code: "P17",
    name: "Agent Activity Page",
    description: "Shows live what the agents in a checkout do. Pick one on the left to follow its conversation.",
    adjustments: [
      ["Side width", "How much room the list of agents takes."],
      ["Detail", "How much of each step shows."],
    ],
    keywords: "watch monitor live claude codex session",
  },
  {
    code: "P18",
    name: "Agent List",
    description: "The agents that are at work or were a moment ago, each with its state.",
    adjustments: [
      ["Order", "Which agent comes first."],
      ["State colors", "How one that waits for approval stands out."],
    ],
    keywords: "sessions sidebar working waiting idle",
  },
  {
    code: "P19",
    name: "Agent Step",
    description: "One command or edit in an agent's conversation. It opens to show what went in and came out.",
    adjustments: [
      ["Folding", "Whether steps start open."],
      ["Summary", "How much of the command shows while closed."],
    ],
    keywords: "tool call bash command result output",
  },
];

export function matches(entry, query, group = "") {
  if (!entry.code.startsWith(group)) return false;
  const { code, name, description, adjustments, keywords = "" } = entry;
  const text = normalize([code, groups[code[0]], name, description, ...adjustments.flat(), keywords].join(" "));
  return normalize(query)
    .split(/\s+/)
    .every((word) => text.includes(word));
}

function normalize(text) {
  return text.toLowerCase().replaceAll(/[#-]/g, " ").trim();
}
