import { ScrollArea } from "@alexgorbatchev/shadcn";
import type { PropsWithChildren, ReactElement } from "react";

/** Bounds log lines to a whole number of lines, so neither edge cuts one at rest, with a scrollbar beside them. */
export function LogScrollArea({ children }: PropsWithChildren): ReactElement {
  return (
    <ScrollArea data-testid="LogScrollArea" render={<div className="mt-3 max-h-[22lh]" />}>
      {children}
    </ScrollArea>
  );
}
