import { Button, IconText } from "@alexgorbatchev/shadcn";
import { ScanLineIcon } from "lucide-react";
import { useContext, type JSX } from "react";

import { Icon } from "../../../../components/ui/Icon";
import { ToolbarPopover } from "../../../shared/components/ToolbarPopover";
import { ToolbarSegment } from "../../../shared/components/ToolbarSegment";
import { MobileToolbarContext } from "../../../shared/mobileToolbarContext";
import type { IExternalDevtoolsLauncher } from "../types";

interface IExternalDevtoolsPanelProps {
  launchers: IExternalDevtoolsLauncher[];
  onToggleLauncher: (launcherId: string) => void;
}

/**
 * Toolbar segment that proxies detected third-party devtools launchers as pressed/unpressed toggles; the host
 * library keeps owning its panels.
 */
export function ExternalDevtoolsPanel({
  launchers,
  onToggleLauncher,
}: IExternalDevtoolsPanelProps): JSX.Element | null {
  const isMobile = useContext(MobileToolbarContext);
  if (launchers.length === 0) {
    return null;
  }

  const buttons = launchers.map((launcher: IExternalDevtoolsLauncher) => (
    <Button
      variant={launcher.isOpen ? "default" : "secondary"}
      key={launcher.id}
      aria-pressed={launcher.isOpen}
      title={launcher.title}
      onClick={(): void => onToggleLauncher(launcher.id)}
    >
      {launcher.label}
    </Button>
  ));
  if (isMobile) {
    return (
      <ToolbarPopover
        panelLabel="Inspectors"
        panelWidth="sm"
        testId="ExternalDevtoolsPanel"
        triggerLabel={`Inspectors: ${launchers.length}`}
        triggerContent={
          <>
            <IconText startEnhancer={<Icon glyph={ScanLineIcon} />} gap="sm">
              Inspectors
            </IconText>
            <span className="ml-auto text-muted-foreground">{launchers.length}</span>
          </>
        }
      >
        <div className="flex flex-wrap gap-1 p-1">{buttons}</div>
      </ToolbarPopover>
    );
  }

  return (
    <ToolbarSegment ariaLabel="External devtools" testId="ExternalDevtoolsPanel">
      {buttons}
    </ToolbarSegment>
  );
}
