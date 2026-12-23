import { Fragment, type ReactElement } from "react";
import { cn } from "../../lib/utils";

interface IPathTextProps {
  path: string;
  /** Secondary information beside a more important value. */
  isSecondary?: boolean;
}

/** A path that wraps between its folders, and inside a name only when that name alone is too long. */
export function PathText({ path, isSecondary = false }: IPathTextProps): ReactElement {
  return (
    <span
      data-testid="PathText"
      className={cn("min-w-0 whitespace-normal wrap-anywhere", isSecondary && "text-xs text-muted-foreground")}
    >
      {path.split(/(?<=\/)/).map((segment, index) => (
        <Fragment key={index}>
          {index > 0 && <wbr />}
          {segment}
        </Fragment>
      ))}
    </span>
  );
}
