import { EditorView } from "@codemirror/view";
import type { Meta, StoryObj } from "@storybook/react";
import { useMemo, useState, type ComponentProps, type JSX } from "react";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";

import { DevtoolsTopLayer } from "@/devtools/shared/components/DevtoolsTopLayer";
import {
  readDevtoolsStoryShadowCanvas,
  renderInDevtoolsStoryShadowRoot,
  StorybookThemeProvider,
} from "@/devtools/shared/components/stories/helpers";
import type { ConfigurationSource, IConfigurationStatus } from "../../../../shared/types";
import { readContrastRatio } from "../../../../../../../../test-support/readContrastRatio";
import type { ConfigSaveResult, IConfigEditorClient } from "../../types";
import { ConfigEditorPanel } from "../ConfigEditorPanel";
import {
  factory_configEditorClient,
  fixture_acceptedConfiguration,
  fixture_includeFile,
  fixture_manifestFile,
  fixture_portIssue,
  fixture_sharedConfigFile,
} from "./fixtures";

type ConfigEditorPanelProps = ComponentProps<typeof ConfigEditorPanel>;

// The devhost a story talks to. The meta's `beforeEach` creates it before the panel renders; a story's own
// `beforeEach` can replace it.
let storyClient: IConfigEditorClient;

const meta: Meta<typeof ConfigEditorPanel> = {
  title: "@alexgorbatchev/devhost-ui/devtools/features/configEditor/components/ConfigEditorPanel",
  component: ConfigEditorPanel,
  args: {
    configuration: fixture_acceptedConfiguration,
    homeDirectoryPath: "/home/alex",
    isOpen: true,
    onClose: fn(),
    projectRootPath: "/home/alex/shop",
  },
  beforeEach: (): void => {
    storyClient = factory_configEditorClient();
  },
  // Typing reaches the editor only in the document: user-event types into the focused element of the document,
  // which is the host of a shadow root rather than the field inside it.
  render: (args, context) => (
    <StorybookThemeProvider globals={context.globals}>
      <DevtoolsTopLayer>
        <ConfigEditorPanelHarness
          {...args}
          client={storyClient}
          reloadError={typeof context.parameters.reloadError === "string" ? context.parameters.reloadError : undefined}
        />
      </DevtoolsTopLayer>
    </StorybookThemeProvider>
  ),
};

export default meta;

type Story = StoryObj<typeof meta>;

interface IConfigEditorPanelHarnessProps extends ConfigEditorPanelProps {
  /** Why devhost rejects the reload that follows a save; the reload is accepted without it. */
  reloadError?: string;
}

// Plays devhost's side of a save: the reload that follows it finishes, and the health stream reports it.
function ConfigEditorPanelHarness({ reloadError, ...props }: IConfigEditorPanelHarnessProps): JSX.Element {
  const [configuration, setConfiguration] = useState<IConfigurationStatus[]>(() => props.configuration);
  const client: IConfigEditorClient = useMemo(
    () => ({
      ...props.client,
      save: async (path: string, content: string, baseVersion: string): Promise<ConfigSaveResult> => {
        const result: ConfigSaveResult = await props.client.save(path, content, baseVersion);
        const source: ConfigurationSource = path === fixture_sharedConfigFile.path ? "config" : "manifest";

        if (result.kind === "saved") {
          setConfiguration((current: IConfigurationStatus[]) =>
            current.map((status: IConfigurationStatus) =>
              status.source === source ? { error: reloadError, reloads: status.reloads + 1, source } : status,
            ),
          );
        }

        return result;
      },
    }),
    [props.client, reloadError],
  );

  return <ConfigEditorPanel {...props} client={client} configuration={configuration} />;
}

async function openPanel(canvas: ReturnType<typeof within>) {
  const dialog: HTMLElement = await canvas.findByRole("dialog", { name: "Configuration" });
  const editor: HTMLElement = await within(dialog).findByRole("textbox", { name: "Configuration file" });

  // The window fades in; it is measured and used once it is opaque.
  await waitFor(() => expect(dialog).toBeVisible());
  await Promise.all(dialog.getAnimations().map((animation) => animation.finished));
  await waitFor(() => expect(editor).toHaveTextContent('name = "shop"'));

  return { dialog, editor };
}

// The file list renders beside the window, so its options are found on the page. Escape closes only the list.
async function readConfigFileOptions(canvas: ReturnType<typeof within>, fileSelect: HTMLElement): Promise<string[]> {
  await userEvent.click(fileSelect);
  const listbox: HTMLElement = await canvas.findByRole("listbox");
  const labels: string[] = within(listbox)
    .getAllByRole("option")
    .map((option) => option.textContent ?? "");
  await userEvent.keyboard("{Escape}");
  await waitFor(() => expect(canvas.queryByRole("listbox")).toBeNull());
  return labels;
}

async function chooseConfigFile(
  canvas: ReturnType<typeof within>,
  fileSelect: HTMLElement,
  label: string,
): Promise<void> {
  await userEvent.click(fileSelect);
  await userEvent.click(await canvas.findByRole("option", { name: label }));
  await waitFor(() => expect(canvas.queryByRole("listbox")).toBeNull());
}

// Types at the start of the file. A synthetic click carries no coordinates, so the editor places its cursor at the
// position nearest the viewport origin: the start of the text. In user-event keys, "[[" types "[".
async function typeAtStart(editor: HTMLElement, keys: string): Promise<void> {
  await userEvent.click(editor);
  await userEvent.keyboard(keys);
}

async function findCompletions(dialog: HTMLElement): Promise<HTMLElement> {
  return within(dialog).findByRole("listbox", { name: "Completions" });
}

// The list follows each keystroke after a moment, so typing goes on once a finished word has closed it.
async function waitForCompletionsToClose(dialog: HTMLElement): Promise<void> {
  await waitFor(() => expect(within(dialog).queryByRole("listbox", { name: "Completions" })).toBeNull());
}

export const EditsAFile: Story = {
  play: async ({ canvasElement }): Promise<void> => {
    const canvas = within(canvasElement);
    const { dialog, editor } = await openPanel(canvas);
    const fileSelect: HTMLElement = within(dialog).getByRole("combobox", { name: "File" });
    const saveButton: HTMLElement = within(dialog).getByRole("button", { name: "Save" });

    await expect(await readConfigFileOptions(canvas, fileSelect)).toEqual([
      "devhost.toml",
      "packages/api/devhost.toml",
      "~/.config/devhost/config.toml",
    ]);
    await expect(dialog).toBeVisible();
    await expect(saveButton).toBeDisabled();

    await typeAtStart(editor, "# note{Enter}");
    await waitFor(() => expect(within(fileSelect).getByText("devhost.toml (unsaved)", { exact: true })).toBeVisible());
    await expect(saveButton).toBeEnabled();

    // Another file shows its own text, and the change stays with the first file.
    await chooseConfigFile(canvas, fileSelect, "packages/api/devhost.toml");
    await waitFor(() => expect(editor).toHaveTextContent("port = 4000"));
    await expect(saveButton).toBeDisabled();
    await chooseConfigFile(canvas, fileSelect, "devhost.toml (unsaved)");
    await waitFor(() => expect(editor).toHaveTextContent("# note"));

    await userEvent.click(within(dialog).getByRole("button", { name: "Revert" }));
    await waitFor(() => expect(editor).not.toHaveTextContent("# note"));
    await expect(within(fileSelect).getByText("devhost.toml", { exact: true })).toBeVisible();
    await expect(saveButton).toBeDisabled();
  },
};

// The editor reports typed text through the input it observes, outside any browser event, so the panel renders that
// text a task later and runs its effects later still. Text typed in between survives the panel catching up, and the
// cursor stays after it.
export const KeepsTextTypedWhileThePageCatchesUp: Story = {
  play: async ({ canvasElement }): Promise<void> => {
    const { dialog, editor } = await openPanel(within(canvasElement));
    const editorView: EditorView | null = EditorView.findFromDOM(editor);

    if (editorView === null) {
      throw new Error("The configuration editor has no CodeMirror view.");
    }

    const append = (text: string): void => {
      const end: number = editorView.state.doc.length;
      editorView.dispatch({ changes: { from: end, insert: text }, selection: { anchor: end + text.length } });
    };
    const saveButton: HTMLElement = within(dialog).getByRole("button", { name: "Save" });
    // Save turns on in the render of the first edit, before that render's effects run.
    const firstEditRender = new MutationObserver((): void => {
      if (!saveButton.hasAttribute("disabled")) {
        firstEditRender.disconnect();
        append("b");
      }
    });

    firstEditRender.observe(saveButton, { attributeFilter: ["disabled"] });
    append("a");
    await waitFor(() => expect(editorView.state.doc.toString()).toBe(`${fixture_manifestFile.content}ab`));
    // Every render and effect the two edits started has run once the page goes idle.
    await new Promise<void>((resolve) => {
      requestIdleCallback(() => resolve());
    });

    await expect(editorView.state.doc.toString()).toBe(`${fixture_manifestFile.content}ab`);
    await expect(editorView.state.selection.main.head).toBe(editorView.state.doc.length);
  },
};

export const CompletesSettings: Story = {
  play: async ({ canvasElement }): Promise<void> => {
    const { dialog, editor } = await openPanel(within(canvasElement));

    await typeAtStart(editor, "[[devtools.con");
    await expect(
      within(await findCompletions(dialog))
        .getAllByRole("option")
        .map((option) => option.textContent),
    ).toEqual(["configEditor"]);
    await userEvent.click(within(await findCompletions(dialog)).getByRole("option", { name: "configEditor" }));
    await userEvent.keyboard("]");
    await waitForCompletionsToClose(dialog);
    await userEvent.keyboard("{Enter}ena");
    await userEvent.click(await within(await findCompletions(dialog)).findByRole("option", { name: "enabled" }));
    await userEvent.keyboard(" = true");
    await waitForCompletionsToClose(dialog);
    await userEvent.keyboard("{Enter}[[devtools.status]");
    await waitForCompletionsToClose(dialog);
    // A setting with fixed values offers them as soon as its value starts, quoted.
    await userEvent.keyboard("{Enter}position = ");
    await userEvent.click(await within(await findCompletions(dialog)).findByRole("option", { name: "bottom-right" }));
    await waitFor(() =>
      expect([...editor.querySelectorAll(".cm-line")].slice(0, 4).map((line) => line.textContent)).toEqual([
        "[devtools.configEditor]",
        "enabled = true",
        "[devtools.status]",
        'position = "bottom-right"name = "shop"',
      ]),
    );
  },
};

export const ShowsIssuesWhileTyping: Story = {
  play: async ({ canvasElement }): Promise<void> => {
    const canvas = within(canvasElement);
    const { dialog, editor } = await openPanel(canvas);

    await chooseConfigFile(canvas, within(dialog).getByRole("combobox", { name: "File" }), "packages/api/devhost.toml");
    await waitFor(() => expect(editor).toHaveTextContent("port = 4000"));
    await typeAtStart(editor, "port = 0{Enter}");

    const diagnostics: HTMLElement = await within(dialog).findByRole("listbox", { name: "Diagnostics" });

    await expect(await within(diagnostics).findByText(fixture_portIssue.message)).toBeVisible();
    await waitFor(() =>
      expect(storyClient.check).toHaveBeenLastCalledWith(
        fixture_includeFile.path,
        `port = 0\n${fixture_includeFile.content}`,
      ),
    );
  },
};

export const SavesAndApplies: Story = {
  play: async ({ canvasElement }): Promise<void> => {
    const { dialog, editor } = await openPanel(within(canvasElement));

    await typeAtStart(editor, "# saved{Enter}");
    await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));

    await expect(await within(dialog).findByText("Saved and applied.")).toBeVisible();
    await expect(storyClient.save).toHaveBeenCalledWith(
      fixture_manifestFile.path,
      `# saved\n${fixture_manifestFile.content}`,
      fixture_manifestFile.version,
    );
    await expect(
      within(within(dialog).getByRole("combobox", { name: "File" })).getByText("devhost.toml", { exact: true }),
    ).toBeVisible();
    await expect(within(dialog).getByRole("button", { name: "Save" })).toBeDisabled();
  },
};

export const ReloadRejectsTheSave: Story = {
  parameters: { reloadError: 'Manifest schema is invalid:\nservices.api Unrecognized key: "prot"' },
  play: async ({ canvasElement }): Promise<void> => {
    const { dialog, editor } = await openPanel(within(canvasElement));

    await typeAtStart(editor, "# saved{Enter}");
    await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));

    const notice: HTMLElement = await within(dialog).findByRole("alert");

    await expect(notice).toHaveTextContent("devhost kept the previous configuration");
    await expect(notice).toHaveTextContent('services.api Unrecognized key: "prot"');
  },
};

export const ConflictsWithTheFileOnDisk: Story = {
  beforeEach: (): void => {
    const diskFile = { ...fixture_manifestFile, content: 'name = "theirs"\n', version: "manifest-2" };

    storyClient = {
      ...factory_configEditorClient(),
      save: fn(async () => ({ file: diskFile, kind: "conflict" as const })),
    };
  },
  play: async ({ canvasElement }): Promise<void> => {
    const { dialog, editor } = await openPanel(within(canvasElement));

    await typeAtStart(editor, "# mine{Enter}");
    await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));

    const notice: HTMLElement = await within(dialog).findByRole("alert");

    await expect(notice).toHaveTextContent("The file changed on disk");
    await userEvent.click(within(notice).getByRole("button", { name: "Load from disk" }));
    await waitFor(() => expect(editor).toHaveTextContent('name = "theirs"'));
    await expect(editor).not.toHaveTextContent("# mine");
    await expect(within(dialog).queryByRole("alert")).toBeNull();
    await expect(within(dialog).getByRole("button", { name: "Save" })).toBeDisabled();
  },
};

export const RefusesInvalidContent: Story = {
  beforeEach: (): void => {
    storyClient = {
      ...factory_configEditorClient(),
      save: fn(async () => ({ issues: [fixture_portIssue], kind: "refused" as const })),
    };
  },
  play: async ({ canvasElement }): Promise<void> => {
    const { dialog, editor } = await openPanel(within(canvasElement));

    await typeAtStart(editor, "# refused{Enter}");
    await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));

    await expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "devhost refused the saveThe file was not written. The issues are listed below the editor.",
    );
    await expect(
      within(within(dialog).getByRole("combobox", { name: "File" })).getByText("devhost.toml (unsaved)", {
        exact: true,
      }),
    ).toBeVisible();
  },
};

export const CannotLoadTheFiles: Story = {
  beforeEach: (): void => {
    storyClient = {
      ...factory_configEditorClient(),
      listFiles: fn(async () => ({ error: "devhost is still starting the stack" })),
    };
  },
  play: async ({ canvasElement }): Promise<void> => {
    const dialog: HTMLElement = await within(canvasElement).findByRole("dialog", { name: "Configuration" });

    await expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "The configuration could not be loadeddevhost is still starting the stack",
    );
    await expect(within(dialog).getByRole("combobox", { name: "File" })).toBeDisabled();
    await expect(within(dialog).queryByRole("textbox", { name: "Configuration file" })).toBeNull();
  },
};

export const ClosesWithoutLosingChanges: Story = {
  play: async ({ args, canvasElement }): Promise<void> => {
    const { dialog, editor } = await openPanel(within(canvasElement));

    const fileSelect: HTMLElement = within(dialog).getByRole("combobox", { name: "File" });
    await typeAtStart(editor, "# kept{Enter}");
    // Escape right after typing cancels the editor's pending completions, and in the open file list it closes only
    // the list; from the rest of the window it closes the window.
    await userEvent.click(fileSelect);
    await within(canvasElement).findByRole("listbox");
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(within(canvasElement).queryByRole("listbox")).toBeNull());
    await expect(args.onClose).toHaveBeenCalledTimes(0);
    await userEvent.keyboard("{Escape}");
    await expect(args.onClose).toHaveBeenCalledTimes(1);
    await expect(args.onClose).toHaveBeenNthCalledWith(1);
    await userEvent.click(within(dialog).getByRole("button", { name: "Close" }));
    await expect(args.onClose).toHaveBeenCalledTimes(2);
    await expect(args.onClose).toHaveBeenNthCalledWith(2);
    await expect(within(fileSelect).getByText("devhost.toml (unsaved)", { exact: true })).toBeVisible();
  },
};

/** The toolbar's Config button opens the editor on a phone too, where its actions wrap under the file list. */
export const KeepsItsActionsInsideANarrowWindow: Story = {
  globals: { viewport: { value: "configEditorMobile", isRotated: false } },
  parameters: {
    viewport: {
      options: {
        configEditorMobile: {
          name: "Mobile config editor (390 × 844)",
          styles: { width: "390px", height: "844px" },
          type: "mobile",
        },
      },
    },
  },
  play: async ({ canvasElement }): Promise<void> => {
    const canvas = within(canvasElement);
    const { dialog } = await openPanel(canvas);
    const fileSelect: HTMLElement = within(dialog).getByRole("combobox", { name: "File" });

    await chooseConfigFile(canvas, fileSelect, "~/.config/devhost/config.toml");
    const windowBounds: DOMRect = dialog.getBoundingClientRect();
    const editorTop: number = within(dialog).getByTestId("ConfigEditorPanel--editor").getBoundingClientRect().top;
    const controls: HTMLElement[] = [
      fileSelect,
      ...["Revert", "Save", "Close"].map((name) => within(dialog).getByRole("button", { name })),
    ];

    for (const control of controls) {
      const bounds: DOMRect = control.getBoundingClientRect();
      await expect(bounds.left).toBeGreaterThanOrEqual(windowBounds.left);
      await expect(bounds.right).toBeLessThanOrEqual(windowBounds.right);
      await expect(bounds.bottom).toBeLessThanOrEqual(editorTop);
    }
  },
};

export const Closed: Story = {
  args: { isOpen: false },
  play: async ({ canvasElement }): Promise<void> => {
    await expect(within(canvasElement).queryByRole("dialog", { name: "Configuration" })).toBeNull();
    await expect(storyClient.listFiles).not.toHaveBeenCalled();
  },
};

const readableSyntaxPlay: Story["play"] = async ({ canvasElement }): Promise<void> => {
  const { editor } = await openPanel(await readDevtoolsStoryShadowCanvas(canvasElement));

  // A table header, a key, and a string on a line the cursor is not on, and the first line under the cursor.
  for (const text of ["[devtools.status]", "position", '"top-right"', '"shop"']) {
    await expect(readContrastRatio(within(editor).getByText(text))).toBeGreaterThanOrEqual(4.5);
  }
};

// In the devtools shadow root, as in production, the editor's styles mount into that root.
const renderInShadowRoot: Story["render"] = (args, context) =>
  renderInDevtoolsStoryShadowRoot(
    <StorybookThemeProvider globals={context.globals}>
      <ConfigEditorPanelHarness {...args} client={storyClient} />
    </StorybookThemeProvider>,
  );

export const ReadableSyntaxDark: Story = {
  globals: { devhostTheme: "dark" },
  play: readableSyntaxPlay,
  render: renderInShadowRoot,
};

export const ReadableSyntaxLight: Story = {
  globals: { devhostTheme: "light" },
  play: readableSyntaxPlay,
  render: renderInShadowRoot,
};
