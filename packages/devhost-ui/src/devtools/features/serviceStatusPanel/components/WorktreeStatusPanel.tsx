import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@alexgorbatchev/shadcn";
import { useRef, useState, type JSX } from "react";
import { GitBranchIcon } from "lucide-react";

import { Icon } from "../../../../components/ui/Icon";
import { ToolbarPopover } from "../../../shared/components/ToolbarPopover";
import type { IWorktreeRepository, ServiceHealth } from "../../../shared/types";
import { readNonDefaultBranches } from "../readNonDefaultBranches";
import { WorktreePicker } from "./WorktreePicker";

interface IWorktreeStatusPanelProps {
  repositories: IWorktreeRepository[];
  services: ServiceHealth[];
  onRefreshWorktrees: () => Promise<string | null>;
  onSwitchWorktree: (repositoryId: string, path: string) => Promise<string | null>;
}

export function WorktreeStatusPanel(props: IWorktreeStatusPanelProps): JSX.Element | null {
  const [repositoryId, setRepositoryId] = useState<string | null>(null);
  const [openCount, setOpenCount] = useState<number>(0);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const selected = props.repositories.find((repository) => repository.id === repositoryId) ?? props.repositories[0];
  const branches = readNonDefaultBranches(props.repositories);
  const label = branches.length === 0 ? "Worktrees" : `Worktrees, non-default branches: ${branches.join(", ")}`;
  const hasError = props.repositories.some(
    (repository) =>
      repository.error !== undefined ||
      repository.blockedReason !== undefined ||
      !repository.worktrees.some((entry) => entry.path === repository.selectedPath && entry.available),
  );
  const currentCheckouts = props.repositories.flatMap((repository) => {
    const checkout = repository.worktrees.find((entry) => entry.path === repository.selectedPath);
    const branch = checkout?.branch || (checkout?.detached === true ? `Detached ${checkout.head.slice(0, 7)}` : "");
    return branch === "" ? [] : [props.repositories.length === 1 ? branch : `${repository.name}: ${branch}`];
  });
  const close = (): void => {
    const popover = trigger.current?.popoverTargetElement;
    if (popover instanceof HTMLElement) popover.hidePopover();
    trigger.current?.focus();
  };
  if (selected === undefined) return null;

  return (
    <ToolbarPopover
      bodyClassName="flex flex-col"
      testId="WorktreeStatusPanel"
      panelLabel="Worktrees"
      panelWidth="lg"
      triggerLabel={hasError ? `${label}, attention required` : label}
      title={branches.length > 0 ? label : `Worktrees: ${currentCheckouts.join(", ")}`}
      triggerReference={trigger}
      triggerContent={
        <>
          <Icon glyph={GitBranchIcon} tone={hasError ? "destructive" : "current"} />
          {currentCheckouts.length > 0 ? <span className="truncate">{currentCheckouts.join(", ")}</span> : null}
        </>
      }
      onOpenChange={(isOpen): void => {
        if (isOpen) setOpenCount((count) => count + 1);
      }}
      headerEndEnhancer={
        props.repositories.length > 1 ? (
          <Select
            items={props.repositories.map((repository) => ({ value: repository.id, label: repository.name }))}
            value={selected.id}
            onValueChange={(value): void => {
              if (value !== null) setRepositoryId(value);
            }}
          >
            <SelectTrigger aria-label="Repository" size="sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent alignItemWithTrigger={false} align="start">
              {props.repositories.map((repository) => (
                <SelectItem key={repository.id} value={repository.id}>
                  {repository.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : undefined
      }
    >
      {openCount > 0 ? (
        <WorktreePicker
          key={`${selected.id}:${openCount}`}
          repository={selected}
          hasRestartingService={
            props.services.some((service) => service.restarting === true) ||
            props.repositories.some((repository) => repository.switching)
          }
          onClose={close}
          onRefresh={props.onRefreshWorktrees}
          onSwitch={props.onSwitchWorktree}
        />
      ) : null}
    </ToolbarPopover>
  );
}
