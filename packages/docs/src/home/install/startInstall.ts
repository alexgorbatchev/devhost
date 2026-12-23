import { readRequiredElement } from "../readRequiredElement";

const copiedDuration = 1800;

// Shows the commands for the chosen platform, starting with the visitor's own when the browser gives it away.
export function startInstall(root: HTMLElement): void {
  const choices = Array.from(root.querySelectorAll<HTMLInputElement>("[data-platform]"));
  const show = (platform: string | undefined): void => {
    root.querySelectorAll<HTMLElement>("[data-install-command]").forEach((command) => {
      command.hidden = command.dataset.installCommand !== platform;
    });
  };
  choices.forEach((choice) => choice.addEventListener("change", () => show(choice.dataset.platform)));
  if (/Linux/.test(navigator.userAgent) && !/Android/.test(navigator.userAgent)) {
    const linux = readRequiredElement(root, '[data-platform="linux-x64"]', HTMLInputElement);
    linux.checked = true;
    show(linux.dataset.platform);
  }

  for (const button of root.querySelectorAll<HTMLButtonElement>("[data-copy]")) {
    const label = readRequiredElement(button, "[data-label]", HTMLElement);
    button.addEventListener("click", async () => {
      const source = root.querySelector(`${button.dataset.copy}:not([hidden])`);
      label.textContent = await copyText(source?.textContent?.trim() ?? "");
      window.setTimeout(() => {
        label.textContent = "Copy";
      }, copiedDuration);
    });
  }
}

async function copyText(text: string): Promise<string> {
  try {
    await navigator.clipboard.writeText(text);
    return "Copied";
  } catch {
    // The browser refuses the clipboard on plain HTTP and without permission; the text is still there to select.
    return "Select it";
  }
}
