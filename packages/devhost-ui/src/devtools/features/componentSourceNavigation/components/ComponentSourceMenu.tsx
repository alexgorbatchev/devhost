import { Badge, Button, Card, CardHeader, CardTitle } from "@alexgorbatchev/shadcn";
import type { JSX } from "react";
import { useMemo } from "react";

import { InlineNotice } from "../../../shared";
import { FloatingSurface } from "../../../shared/components/FloatingSurface";
import type { IComponentSourceMenuItem } from "../types";

interface IComponentSourceMenuProps {
  errorMessage?: string;
  isOpen: boolean;
  items: IComponentSourceMenuItem[];
  onItemClick: (index: number) => void;
  position: {
    x: number;
    y: number;
  };
  title: string;
}

const menuWidthInPixels: number = 400;
const menuViewportPaddingInPixels: number = 10;
const menuHeaderHeightInPixels: number = 26;
const menuErrorHeightInPixels: number = 28;
const menuPerItemHeightInPixels: number = 44;

/**
 * Chooser shown on Alt + right-click listing the component chain under the pointer. It stays mounted while it
 * fades out; the owner keeps passing the last menu contents with `isOpen` false.
 */
export function ComponentSourceMenu({
  errorMessage,
  isOpen,
  items,
  onItemClick,
  position,
  title,
}: IComponentSourceMenuProps): JSX.Element | null {
  const menuPosition = useMemo(() => {
    const maxLeft: number = Math.max(
      menuViewportPaddingInPixels,
      window.innerWidth - menuWidthInPixels - menuViewportPaddingInPixels,
    );
    const estimatedMenuHeight: number =
      menuHeaderHeightInPixels +
      (errorMessage === undefined ? 0 : menuErrorHeightInPixels) +
      items.length * menuPerItemHeightInPixels;
    const maxTop: number = Math.max(
      menuViewportPaddingInPixels,
      window.innerHeight - estimatedMenuHeight - menuViewportPaddingInPixels,
    );

    return {
      left: Math.min(position.x, maxLeft),
      top: Math.min(position.y, maxTop),
    };
  }, [errorMessage, items.length, position.x, position.y]);

  if (items.length === 0) {
    return null;
  }

  return (
    <FloatingSurface
      aria-label={title}
      data-component-source-menu=""
      data-testid="ComponentSourceMenu"
      isOpen={isOpen}
      left={menuPosition.left}
      top={menuPosition.top}
      width="md"
    >
      <Card size="sm">
        <CardHeader>
          <CardTitle>{title}</CardTitle>
        </CardHeader>
        {errorMessage !== undefined ? <InlineNotice tone="danger">{errorMessage}</InlineNotice> : null}
        <div className="max-h-[min(60vh,480px)] overflow-auto">
          {items.map((item: IComponentSourceMenuItem, index: number) => {
            return (
              <Button
                key={item.key}
                align="start"
                data-testid="ComponentSourceMenu--item"
                fullWidth
                render={
                  <button className="rounded-none px-2 py-1 font-normal not-first:border-t not-first:border-t-border hover:bg-secondary hover:shadow-[inset_2px_0_0_var(--primary)] focus-visible:bg-secondary focus-visible:shadow-[inset_2px_0_0_var(--primary)] focus-visible:-outline-offset-2" />
                }
                size="inline"
                type="button"
                variant="plain"
                onClick={(): void => {
                  onItemClick(index);
                }}
              >
                <span className="grid w-full min-w-0 gap-0.5">
                  <span className="flex flex-wrap items-center gap-1">
                    <span className="text-lg font-bold">{`<${item.displayName}>`}</span>
                    {item.props.map((prop) => {
                      return (
                        <Badge variant="secondary" key={`${item.key}-${prop.name}`} title={prop.title}>
                          {prop.name}
                        </Badge>
                      );
                    })}
                  </span>
                  {/* Truncates from the left so the file name and line stay visible for long paths. */}
                  <span
                    className="truncate text-left text-xs text-muted-foreground [direction:rtl]"
                    title={item.sourceLabel}
                  >
                    {item.sourceLabel}
                  </span>
                </span>
              </Button>
            );
          })}
        </div>
      </Card>
    </FloatingSurface>
  );
}
