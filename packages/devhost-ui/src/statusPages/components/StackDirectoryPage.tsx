import {
  Badge,
  Button,
  ButtonLink,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
  Field,
  FieldLabel,
  Input,
} from "@alexgorbatchev/shadcn";
import { LayersIcon, RefreshCwIcon } from "lucide-react";
import { useId, type ReactElement } from "react";
import type { DirectoryStack } from "../types";
import { StackDirectoryCard } from "./StackDirectoryCard";

interface IStackDirectoryPageProps {
  stacks: DirectoryStack[];
  query: string;
}

export function StackDirectoryPage({ stacks, query }: IStackDirectoryPageProps): ReactElement {
  const id = useId();
  const urlCount = stacks.reduce(
    (count, stack) => count + stack.services.reduce((sum, service) => sum + service.urls.length, 0),
    0,
  );
  // A stack that did not answer has an unknown number of URLs, so the total is only a minimum.
  const hasUnknownUrls = stacks.some((stack) => stack.error !== "");
  return (
    <main
      data-testid="StackDirectoryPage"
      className="page-frame mx-auto flex w-full max-w-6xl flex-col gap-4 p-4 sm:p-6 wrap-anywhere"
    >
      <header className="flex flex-col gap-3">
        <div className="flex items-center gap-3 text-sm text-muted-foreground">
          <LayersIcon size={20} aria-hidden="true" />
          <span>devhost / stack directory</span>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-col gap-1">
            <h1 className="text-2xl font-semibold tracking-tight">Running stacks</h1>
          </div>
          <div className="flex items-center gap-2" aria-label="Directory totals">
            <Badge variant="secondary">
              {stacks.length} {stacks.length === 1 ? "stack" : "stacks"}
            </Badge>
            {(urlCount > 0 || !hasUnknownUrls) && (
              <Badge variant="secondary">
                {hasUnknownUrls ? `${urlCount}+` : urlCount} {urlCount === 1 && !hasUnknownUrls ? "URL" : "URLs"}
              </Badge>
            )}
          </div>
        </div>
        <form
          role="search"
          method="get"
          className={
            query
              ? "grid items-end gap-3 sm:grid-cols-[minmax(0,1fr)_auto_auto]"
              : "grid items-end gap-3 sm:grid-cols-[minmax(0,1fr)_auto]"
          }
        >
          <Field>
            <FieldLabel htmlFor={id}>Filter stacks</FieldLabel>
            <Input id={id} type="search" name="q" defaultValue={query} placeholder="Stack, service, URL, or path" />
          </Field>
          <Button type="submit" variant="outline">
            <RefreshCwIcon data-icon="inline-start" />
            Refresh / filter
          </Button>
          {query && (
            <ButtonLink href="?" variant="ghost">
              Clear filter
            </ButtonLink>
          )}
        </form>
        {query && (
          <p role="status" className="text-sm text-muted-foreground">
            Showing results for “{query}”
          </p>
        )}
      </header>
      {stacks.length ? (
        <div className="grid min-w-0 grid-cols-1 gap-3">
          {stacks.map((stack) => (
            <StackDirectoryCard key={stack.id || `${stack.pid}:${stack.manifestPath}:${stack.name}`} stack={stack} />
          ))}
        </div>
      ) : (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>{query ? "No matching stacks" : "No stacks running"}</EmptyTitle>
            <EmptyDescription>
              {query
                ? "Try another stack, service, URL, or path."
                : "Start a project with devhost start, then refresh this page."}
            </EmptyDescription>
          </EmptyHeader>
          {query && (
            <EmptyContent>
              <ButtonLink href="?" variant="outline">
                Show all stacks
              </ButtonLink>
            </EmptyContent>
          )}
        </Empty>
      )}
      <p className="text-xs text-muted-foreground">Refresh for the latest status. Configuration files are read-only.</p>
    </main>
  );
}
