import { Button, IconText } from "@alexgorbatchev/shadcn";
import { PauseIcon } from "lucide-react";
import { useContext, type JSX } from "react";

import { Icon } from "../../../../components/ui/Icon";
import { ToolbarSegment } from "../../../shared/components/ToolbarSegment";
import { MobileToolbarContext } from "../../../shared/mobileToolbarContext";

interface IReloadHoldToggleProps {
  isEnabled: boolean;
  onToggle: VoidFunction;
}

export function ReloadHoldToggle({ isEnabled, onToggle }: IReloadHoldToggleProps): JSX.Element {
  const isMobile = useContext(MobileToolbarContext);
  return (
    <ToolbarSegment ariaLabel="Reload hold" testId="ReloadHoldToggle">
      <Button
        variant={isEnabled ? "default" : "secondary"}
        aria-pressed={isEnabled}
        title="Stops scripts, such as a dev server, from reloading this page"
        onClick={onToggle}
      >
        {isMobile ? (
          <span className="flex">
            <IconText startEnhancer={<Icon glyph={PauseIcon} />} gap="sm">
              Hold Reloads
            </IconText>
          </span>
        ) : (
          "Hold Reloads"
        )}
      </Button>
    </ToolbarSegment>
  );
}
