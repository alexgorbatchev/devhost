import { cn } from "../../lib/utils";

interface IKbdProps extends React.ComponentProps<"kbd"> {
  tone?: "muted" | "on-color";
}

export function Kbd({ className, tone = "muted", ...props }: IKbdProps) {
  return (
    <kbd
      data-slot="kbd"
      data-testid="Kbd"
      className={cn(
        "pointer-events-none inline-flex h-4 w-fit shrink-0 items-center justify-center rounded-sm px-1 font-mono text-xs leading-none font-normal whitespace-nowrap select-none",
        tone === "muted" ? "bg-foreground/10 text-muted-foreground" : "bg-current/8",
        className,
      )}
      {...props}
    />
  );
}
