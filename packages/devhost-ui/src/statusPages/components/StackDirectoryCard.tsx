import {
  Alert,
  AlertDescription,
  Badge,
  Button,
  ButtonLink,
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  DescriptionDetails,
  DescriptionList,
  DescriptionListItem,
  DescriptionTerm,
  ErrorAlert,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@alexgorbatchev/shadcn";
import { ArrowUpRightIcon, ChevronDownIcon, FileCodeIcon } from "lucide-react";
import { useId, type ComponentProps, type ReactElement } from "react";
import type { DirectoryStack } from "../types";
import { PathText } from "./PathText";

interface IStackDirectoryCardProps {
  stack: DirectoryStack;
}

// The remaining states, such as "Starting" and "Not started", need no attention and stay neutral.
const STATUS_BADGES: Readonly<Record<string, ComponentProps<typeof Badge>["variant"]>> = {
  Running: "success",
  Exited: "destructive",
  Failed: "destructive",
};

export function StackDirectoryCard({ stack }: IStackDirectoryCardProps): ReactElement {
  const id = useId();
  return (
    <section data-testid="StackDirectoryCard" aria-labelledby={id}>
      <Card size="sm">
        <CardHeader>
          <CardTitle>
            <h2 id={id}>{stack.name}</h2>
          </CardTitle>
          <CardDescription>
            <DescriptionList orientation="aligned" density="compact">
              <DescriptionListItem>
                <DescriptionTerm>Directory</DescriptionTerm>
                <DescriptionDetails>
                  <PathText path={stack.directory || stack.manifestPath || "—"} />
                </DescriptionDetails>
              </DescriptionListItem>
            </DescriptionList>
          </CardDescription>
          <CardAction>
            <Badge variant="outline">PID {stack.pid}</Badge>
          </CardAction>
        </CardHeader>
        <CardContent>
          <div className="flex min-w-0 flex-col gap-2">
            {stack.error && (
              <ErrorAlert title="Stack details unavailable">
                <p>
                  Refresh this page. If the details stay unavailable, run{" "}
                  <code className="rounded-sm bg-muted px-1 whitespace-nowrap text-foreground">devhost stack list</code>{" "}
                  to check that the stack is still running.
                </p>
                <p>Cause: {stack.error.replace(/\.?$/, ".")}</p>
              </ErrorAlert>
            )}
            {!!stack.services.length && (
              <Table layout="fixed" density="compact" aria-label={`${stack.name} services`}>
                <colgroup>
                  <col className="w-24 sm:w-56" />
                  <col className="hidden w-28 sm:table-column" />
                  <col />
                </colgroup>
                <TableHeader>
                  <TableRow>
                    <TableHead scope="col">Service</TableHead>
                    <TableHead scope="col" visibleFrom="sm">
                      Status
                    </TableHead>
                    <TableHead scope="col">URLs / directory</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {stack.services.map((service) => (
                    <TableRow key={service.name}>
                      <TableCell>
                        <div className="flex flex-col items-start gap-1 py-1">
                          <h3 className="max-w-full text-sm font-medium whitespace-normal break-words">
                            {service.name}
                          </h3>
                          <Badge
                            variant={STATUS_BADGES[service.status] ?? "secondary"}
                            render={<span className="sm:hidden" />}
                          >
                            {service.status}
                          </Badge>
                        </div>
                      </TableCell>
                      <TableCell visibleFrom="sm">
                        <Badge variant={STATUS_BADGES[service.status] ?? "secondary"}>{service.status}</Badge>
                      </TableCell>
                      <TableCell>
                        <div className="flex min-w-0 flex-col items-start gap-1 py-1">
                          {service.urls.map((url) => (
                            <ButtonLink key={url} href={url} title={url} variant="link" align="start" size="inline">
                              <PathText path={url} kind="url" />
                              <ArrowUpRightIcon data-icon="inline-end" aria-hidden="true" />
                            </ButtonLink>
                          ))}
                          {!service.urls.length && (
                            <p className="text-sm text-muted-foreground whitespace-normal">No HTTP URL</p>
                          )}
                          {service.directory && <PathText path={service.directory} isSecondary />}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </div>
        </CardContent>
        <CardFooter>
          <div className="min-w-0 w-full">
            <Collapsible>
              <CollapsibleTrigger
                data-testid="StackDirectoryCard--configuration-toggle"
                render={<Button variant="ghost" size="sm" />}
              >
                <FileCodeIcon data-icon="inline-start" />
                Configuration
                {stack.error ? "" : ` · ${stack.configs.length} ${stack.configs.length === 1 ? "file" : "files"}`}
                <ChevronDownIcon data-icon="inline-end" />
              </CollapsibleTrigger>
              <CollapsibleContent>
                <div className="flex min-w-0 flex-col gap-2 pt-2">
                  <DescriptionList orientation="aligned" density="compact">
                    <DescriptionListItem>
                      <DescriptionTerm>Root manifest</DescriptionTerm>
                      <DescriptionDetails>
                        {stack.manifestPath ? (
                          <PathText path={stack.manifestPath} />
                        ) : (
                          "Manifest-free file or port session"
                        )}
                      </DescriptionDetails>
                    </DescriptionListItem>
                    {stack.startedAt && (
                      <DescriptionListItem>
                        <DescriptionTerm>Registered</DescriptionTerm>
                        <DescriptionDetails>{stack.startedAt}</DescriptionDetails>
                      </DescriptionListItem>
                    )}
                  </DescriptionList>
                  {stack.configs.map((config) => (
                    <Collapsible key={config.path}>
                      <CollapsibleTrigger
                        data-testid="StackDirectoryCard--file-toggle"
                        render={<Button variant="outline" size="content" align="start" fullWidth />}
                      >
                        <span className="flex min-w-0 flex-1 items-baseline gap-3 text-left">
                          <span className="min-w-[8ch] shrink-0 text-muted-foreground">{config.kind}</span>
                          <PathText path={config.path} />
                        </span>
                        <ChevronDownIcon data-icon="inline-end" />
                      </CollapsibleTrigger>
                      <CollapsibleContent>
                        <div className="min-w-0 pt-3">
                          {config.error ? (
                            <Alert>
                              <AlertDescription>{config.error}</AlertDescription>
                            </Alert>
                          ) : (
                            <pre className="max-h-96 max-w-full overflow-auto rounded-md bg-muted p-4 text-xs leading-relaxed">
                              <code>{config.content}</code>
                            </pre>
                          )}
                        </div>
                      </CollapsibleContent>
                    </Collapsible>
                  ))}
                </div>
              </CollapsibleContent>
            </Collapsible>
            {!stack.error && (
              <p className="mt-2 text-xs text-muted-foreground">
                Current files on disk. Rejected edits can differ from the running configuration.
              </p>
            )}
          </div>
        </CardFooter>
      </Card>
    </section>
  );
}
