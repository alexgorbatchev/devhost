import type { Meta, StoryObj } from "@storybook/react";
import { expect, fn, userEvent, within } from "storybook/test";
import { RecoveryRepository } from "../RecoveryRepository";
import { fixture_repository } from "./fixtures";
import "../../statusPages.css";

const meta: Meta<typeof RecoveryRepository> = {
  title: "@alexgorbatchev/devhost-ui/statusPages/components/RecoveryRepository",
  component: RecoveryRepository,
  args: { repository: fixture_repository, isDisabled: false, onSelect: fn(async () => {}) },
};
export default meta;
type Story = StoryObj<typeof meta>;
export const SelectCheckout: Story = {
  play: async ({ args, canvasElement }): Promise<void> => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("combobox", { name: "Checkout" }));
    await userEvent.click(await within(canvasElement.ownerDocument.body).findByRole("option", { name: /\/feature$/ }));
    await userEvent.click(canvas.getByRole("button", { name: "Switch worktree" }));
    await expect(args.onSelect).toHaveBeenCalledWith({ repositoryId: "repo", path: "/feature" });
  },
};
export const Blocked: Story = {
  args: {
    repository: {
      ...fixture_repository,
      blockedReason: "Service api is external",
    },
  },
  play: async ({ args, canvasElement }): Promise<void> => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("combobox")).toBeDisabled();
    await expect(canvas.getByText("Service api is external")).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Switch worktree" })).toBeDisabled();
    await expect(args.onSelect).not.toHaveBeenCalled();
  },
};
export const BlockedSavedWorktree: Story = {
  args: {
    repository: {
      ...fixture_repository,
      selectedPath: "/feature",
      blockedReason: "Service api is external",
      error: "Repository services are stopped",
    },
  },
  play: async ({ args, canvasElement }): Promise<void> => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText("Service api is external")).toBeVisible();
    await userEvent.click(canvas.getByRole("combobox", { name: "Checkout" }));
    const body = within(canvasElement.ownerDocument.body);
    await expect(await body.findByRole("option", { name: /\/feature$/ })).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(body.getByRole("option", { name: /\/main$/ }));
    await userEvent.click(canvas.getByRole("button", { name: "Switch worktree" }));
    await expect(args.onSelect).toHaveBeenCalledWith({ repositoryId: "repo", path: "/main" });
  },
};
export const UnavailableCheckout: Story = {
  args: {
    repository: {
      ...fixture_repository,
      selectedPath: "/gone",
      worktrees: [
        ...fixture_repository.worktrees.slice(0, 1),
        { path: "/gone", branch: "", head: "deadbeef", available: false, reason: "Missing checkout", owners: [] },
      ],
    },
  },
  play: async ({ args, canvasElement }): Promise<void> => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Switch worktree" }));
    await expect(args.onSelect).not.toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("combobox", { name: "Checkout" }));
    const unavailable = await within(canvasElement.ownerDocument.body).findByRole("option", {
      name: "Detached deadbeef · /gone · Missing checkout",
    });
    await expect(unavailable).toHaveAttribute("aria-disabled", "true");
  },
};
export const Switching: Story = {
  args: { repository: { ...fixture_repository, switching: true } },
  play: async ({ canvasElement }): Promise<void> => {
    await expect(within(canvasElement).getByRole("button", { name: "Switch worktree" })).toBeDisabled();
  },
};
