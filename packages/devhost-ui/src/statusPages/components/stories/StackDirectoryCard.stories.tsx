import type { Meta, StoryObj } from "@storybook/react";
import { expect, userEvent, within } from "storybook/test";
import { StackDirectoryCard } from "../StackDirectoryCard";
import { fixture_directoryStack, fixture_unavailableStack } from "./fixtures";
import { readContrastRatio } from "../../../../../../test-support/readContrastRatio";
import "../../statusPages.css";

const meta: Meta<typeof StackDirectoryCard> = {
  title: "@alexgorbatchev/devhost-ui/statusPages/components/StackDirectoryCard",
  component: StackDirectoryCard,
  args: { stack: fixture_directoryStack },
};
export default meta;
type Story = StoryObj<typeof meta>;

export const Running: Story = {
  play: async ({ canvasElement }): Promise<void> => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("link", { name: "https://shop.localhost/" })).toHaveAttribute(
      "href",
      "https://shop.localhost/",
    );
    await expect(canvas.getByRole("link", { name: "https://shop.localhost/api/" })).toHaveAttribute(
      "href",
      "https://shop.localhost/api/",
    );
    await expect(canvas.getByRole("cell", { name: "Not started" })).toBeVisible();
    await expect(canvas.getByText("No HTTP URL")).toBeVisible();
    const configuration = canvas.getByRole("button", { name: "Configuration · 2 files" });
    await userEvent.click(configuration);
    await expect(configuration).toHaveAttribute("aria-expanded", "true");
    await expect(canvas.getByText("Root manifest")).toBeVisible();
    await expect(canvas.getByText("/workspace/shop/devhost.toml", { exact: true, selector: "dd span" })).toBeVisible();
    await expect(canvas.getByText("2026-10-25T00:00:00Z")).toBeVisible();
    const pathEdges = ["/workspace/shop/devhost.toml", "/home/user/.config/devhost/config.toml"].map(
      (path) => canvas.getByText(path, { selector: "button span" }).getBoundingClientRect().left,
    );
    await expect(pathEdges[0]).toBeCloseTo(pathEdges[1], 0);
    const file = canvas.getByRole("button", { name: "manifest /workspace/shop/devhost.toml" });
    await userEvent.click(file);
    await expect(canvas.getByRole("code").textContent).toBe(fixture_directoryStack.configs[0].content);
    await userEvent.click(file);
    await expect(file).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(canvas.getByRole("button", { name: "config /home/user/.config/devhost/config.toml" }));
    await expect(canvas.getByText("File does not exist; defaults apply.")).toBeVisible();
    await userEvent.click(configuration);
    await expect(configuration).toHaveAttribute("aria-expanded", "false");
  },
};

/** A service that is down must not read like an idle one. */
export const FailedServices: Story = {
  args: {
    stack: {
      ...fixture_directoryStack,
      services: ["Failed", "Exited", "Not started"].map((status) => ({
        name: `${status} service`,
        directory: "",
        status,
        urls: [],
      })),
    },
  },
  play: async ({ canvasElement }): Promise<void> => {
    const canvas = within(canvasElement);
    const readBadge = (status: string): Element => {
      const badge = canvas.getByRole("cell", { name: status }).firstElementChild;
      if (badge === null) throw new Error(`The "${status}" cell has no badge.`);
      return badge;
    };
    const readFill = (status: string): string => getComputedStyle(readBadge(status)).backgroundColor;
    await expect(readFill("Failed")).not.toBe(readFill("Not started"));
    await expect(readFill("Exited")).toBe(readFill("Failed"));
    await expect(readContrastRatio(readBadge("Failed"))).toBeGreaterThanOrEqual(4.5);
  },
};

export const Unavailable: Story = {
  args: {
    stack: fixture_unavailableStack,
  },
  play: async ({ canvasElement }): Promise<void> => {
    const canvas = within(canvasElement);
    const alert = within(canvas.getByRole("alert"));
    await expect(alert.getByText("Stack details unavailable")).toBeVisible();
    await expect(alert.getByText(/^Refresh this page\./)).toHaveTextContent(
      "run devhost stack list to check that the stack is still running.",
    );
    await expect(getComputedStyle(alert.getByText("devhost stack list")).whiteSpace).toBe("nowrap");
    await expect(alert.getByText("Cause: the control server is not available.")).toBeVisible();
    await expect(canvas.queryByRole("link")).toBeNull();
    await expect(canvas.queryByText(/^Current files on disk/)).toBeNull();
    await userEvent.click(canvas.getByRole("button", { name: "Configuration" }));
    await expect(canvas.getByText("/workspace/shop/devhost.toml", { exact: true, selector: "dd span" })).toBeVisible();
  },
};

export const ManifestFree: Story = {
  args: {
    stack: {
      ...fixture_directoryStack,
      manifestPath: "",
      directory: "",
      startedAt: "",
      services: [{ name: "files", directory: "", status: "External", urls: ["https://files.localhost/"] }],
      configs: [],
    },
  },
  play: async ({ canvasElement }): Promise<void> => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("cell", { name: "External" })).toBeVisible();
    await expect(canvas.getByRole("link")).toHaveAttribute("href", "https://files.localhost/");
    await userEvent.click(canvas.getByRole("button", { name: "Configuration · 0 files" }));
    await expect(canvas.getByText("Manifest-free file or port session")).toBeVisible();
    await expect(canvas.queryByText("Registered")).toBeNull();
  },
};
