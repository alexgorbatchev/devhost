import {
  Button,
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
  OptionSelect,
} from "@alexgorbatchev/shadcn";
import { useId, type ReactElement } from "react";
import type { IWorktreeSelection, RecoveryRepository as Repository } from "../types";
import { WorktreeOwner } from "./WorktreeOwner";

interface IRecoveryRepositoryProps {
  repository: Repository;
  isDisabled: boolean;
  onSelect: (selection: IWorktreeSelection) => Promise<void>;
}

export function RecoveryRepository({ repository, isDisabled, onSelect }: IRecoveryRepositoryProps): ReactElement {
  const id = useId();
  const isBlocked = !!repository.blockedReason;
  // A blocked repository can still return to its configured checkout, but to no other one.
  const isSwitchDisabled =
    isDisabled ||
    repository.switching ||
    (isBlocked && repository.selectedPath === repository.configuredPath && !repository.error);
  const canSelect = (entry: Repository["worktrees"][number]): boolean =>
    entry.available && (!isBlocked || entry.path === repository.configuredPath);
  const defaultPath = isBlocked ? repository.configuredPath : repository.selectedPath;
  return (
    <section data-testid="RecoveryRepository" className="flex min-w-0 flex-col gap-4">
      <form
        data-repository={repository.id}
        onSubmit={(event) => {
          event.preventDefault();
          const path = new FormData(event.currentTarget).get("path");
          if (
            typeof path === "string" &&
            repository.worktrees.some((entry) => entry.path === path && canSelect(entry))
          ) {
            void onSelect({ repositoryId: repository.id, path });
          }
        }}
      >
        <FieldSet disabled={isSwitchDisabled}>
          <FieldLegend>{repository.name}</FieldLegend>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor={id}>Checkout</FieldLabel>
              <OptionSelect
                key={defaultPath}
                id={id}
                name="path"
                width="full"
                defaultValue={defaultPath}
                disabled={isSwitchDisabled}
                options={repository.worktrees.map((entry) => ({
                  value: entry.path,
                  label: `${entry.branch || `Detached ${entry.head}`} · ${entry.path}${entry.reason ? ` · ${entry.reason}` : ""}`,
                  disabled: !canSelect(entry),
                }))}
              />
              {repository.blockedReason && <FieldDescription>{repository.blockedReason}</FieldDescription>}
              {repository.error && <FieldDescription role="status">{repository.error}</FieldDescription>}
            </Field>
            <Field orientation="horizontal">
              <Button type="submit" variant="outline">
                Switch worktree
              </Button>
            </Field>
          </FieldGroup>
        </FieldSet>
      </form>
      {repository.worktrees.flatMap((entry) =>
        entry.owners.map((owner) => (
          <WorktreeOwner
            key={`${entry.path}:${owner.id}`}
            owner={owner}
            path={entry.path}
            repositoryId={repository.id}
            isDisabled={isDisabled}
            onSelect={onSelect}
          />
        )),
      )}
    </section>
  );
}
