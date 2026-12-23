import { cva } from "class-variance-authority";

type ButtonJoinedEdge = "end" | "none" | "start";
type ButtonShape = "default" | "icon";
type ButtonVariant = "danger" | "default" | "ghost" | "primary" | "surface" | "warning";
type BadgeVariant = "default" | "destructive" | "primary" | "success" | "warning";

// Hover styles are scoped with `enabled:` so the disabled treatment (dashed, hollow, faint) always wins.
const buttonBaseClassName: string = [
  "relative touch-target inline-flex h-control shrink-0 items-center justify-center gap-1 rounded-sm border text-sm whitespace-nowrap select-none",
  "aria-pressed:border-transparent aria-pressed:bg-primary aria-pressed:font-semibold aria-pressed:text-primary-foreground",
  "enabled:aria-pressed:hover:border-primary enabled:aria-pressed:hover:bg-primary-foreground enabled:aria-pressed:hover:text-primary",
  "disabled:cursor-not-allowed disabled:border-dashed disabled:border-border disabled:bg-transparent",
  "disabled:font-normal disabled:text-faint",
].join(" ");

// A button joined to a neighbor on one edge drops its rounding there, so the pair reads as one control.
const buttonJoinedEdgeClassNames: Record<ButtonJoinedEdge, string> = {
  end: "rounded-r-none",
  none: "",
  start: "rounded-l-none",
};

const buttonShapeClassNames: Record<ButtonShape, string> = {
  default: "px-1.5",
  icon: "w-control p-0",
};

const buttonVariantClassNames: Record<ButtonVariant, string> = {
  danger:
    "border-destructive bg-transparent text-destructive enabled:hover:bg-destructive enabled:hover:text-destructive-foreground",
  default: "border-input bg-secondary text-foreground enabled:hover:border-faint enabled:hover:bg-accent",
  ghost:
    "border-transparent bg-transparent text-muted-foreground enabled:hover:bg-accent enabled:hover:text-foreground",
  primary: "border-transparent bg-primary font-semibold text-primary-foreground enabled:hover:brightness-110",
  surface:
    "pointer-events-auto h-[max(28px,var(--ag-control-h))] min-w-0 rounded-md border-edge bg-card px-2 text-card-foreground shadow-frame enabled:hover:bg-accent",
  warning: "border-transparent bg-warning font-semibold text-warning-foreground enabled:hover:brightness-110",
};

export const buttonVariants = cva(buttonBaseClassName, {
  defaultVariants: {
    joinedEdge: "none",
    shape: "default",
    variant: "default",
  },
  variants: {
    joinedEdge: buttonJoinedEdgeClassNames,
    shape: buttonShapeClassNames,
    variant: buttonVariantClassNames,
  },
});

const badgeVariantClassNames: Record<BadgeVariant, string> = {
  default: "border-transparent bg-foreground/10 text-muted-foreground",
  destructive: "border-transparent bg-destructive font-semibold text-destructive-foreground",
  primary: "border-transparent bg-primary font-semibold text-primary-foreground",
  success: "border-transparent bg-success font-semibold text-success-foreground",
  warning: "border-transparent bg-warning font-semibold text-warning-foreground",
};

export const badgeVariants = cva(
  "inline-flex h-4 w-fit shrink-0 items-center gap-1 rounded-sm border px-1 text-xs whitespace-nowrap",
  {
    defaultVariants: {
      variant: "default",
    },
    variants: {
      variant: badgeVariantClassNames,
    },
  },
);
