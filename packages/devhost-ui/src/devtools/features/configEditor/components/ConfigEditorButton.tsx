import { Button, IconText } from "@alexgorbatchev/shadcn";
import type { JSX } from "react";
import { FileCogIcon } from "lucide-react";

import { Icon } from "../../../../components/ui/Icon";

import { ToolbarSegment } from "../../../shared/components/ToolbarSegment";

interface IConfigEditorButtonProps {
  isOpen: boolean;
  /** Whether devhost rejected the last reload of a configuration file. */
  isRejected: boolean;
  onToggle: () => void;
}

/** Opens and closes the config editor from the toolbar. */
export function ConfigEditorButton({ isOpen, isRejected, onToggle }: IConfigEditorButtonProps): JSX.Element {
  return (
    <ToolbarSegment ariaLabel="Configuration" testId="ConfigEditorButton">
      <Button
        aria-expanded={isOpen}
        aria-haspopup="dialog"
        title={isRejected ? "Edit the configuration; devhost rejected its last change" : "Edit the configuration"}
        variant={isRejected ? "destructive" : "secondary"}
        onClick={onToggle}
      >
        <IconText startEnhancer={<Icon glyph={FileCogIcon} />} gap="sm">
          Config
        </IconText>
      </Button>
    </ToolbarSegment>
  );
}
