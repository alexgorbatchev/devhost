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
  return (
    <section data-testid="RecoveryRepository" className="flex min-w-0 flex-col gap-4">
      <form
        data-repository={repository.id}
        onSubmit={(event) => {
          event.preventDefault();
          const path = new FormData(event.currentTarget).get("path");
          if (
            typeof path === "string" &&
            repository.worktrees.some((entry) => entry.path === path && entry.available)
          ) {
            void onSelect({ repositoryId: repository.id, path });
          }
        }}
      >
        <FieldSet disabled={isDisabled || repository.switching || !!repository.blockedReason}>
          <FieldLegend>{repository.name}</FieldLegend>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor={id}>Checkout</FieldLabel>
              <OptionSelect
                key={repository.selectedPath}
                id={id}
                name="path"
                width="full"
                defaultValue={repository.selectedPath}
                disabled={isDisabled || repository.switching || Boolean(repository.blockedReason)}
                options={repository.worktrees.map((entry) => ({
                  value: entry.path,
                  label: `${entry.branch || `Detached ${entry.head}`} · ${entry.path}${entry.reason ? ` · ${entry.reason}` : ""}`,
                  disabled: !entry.available,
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
