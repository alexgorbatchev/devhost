import { Fragment, type ReactElement } from "react";
import { cn } from "../../lib/utils";

type PathKind = "path" | "url";

interface IPathTextProps {
  path: string;
  kind?: PathKind;
  /** Secondary information beside a more important value. */
  isSecondary?: boolean;
}

// A URL also breaks before each dot of its host name and before its port, but never inside "://".
const BREAKS: Readonly<Record<PathKind, RegExp>> = {
  path: /(?<=\/)/,
  url: /(?<=\/)(?!\/)|(?=\.)|(?=:(?!\/\/))/,
};

/** A path or URL that wraps between its parts, and inside a part only when that part alone is too long. */
export function PathText({ path, kind = "path", isSecondary = false }: IPathTextProps): ReactElement {
  return (
    <span
      data-testid="PathText"
      className={cn("min-w-0 whitespace-normal wrap-anywhere", isSecondary && "text-xs text-muted-foreground")}
    >
      {path.split(BREAKS[kind]).map((segment, index) => (
        <Fragment key={index}>
          {index > 0 && <wbr />}
          {segment}
        </Fragment>
      ))}
    </span>
  );
}
