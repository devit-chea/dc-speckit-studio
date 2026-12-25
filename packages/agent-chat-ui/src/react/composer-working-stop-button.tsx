import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Square } from "lucide-react";

export interface ComposerWorkingStopButtonProps {
  onStop: () => void;
  label?: string;
  tooltip?: string;
}

/** Stop button wrapped in a spinning ring (`styles.css` `.acu-working-ring`). */
export function ComposerWorkingStopButton({
  onStop,
  label = "Stop the agent",
  tooltip = "Stop (Esc)",
}: ComposerWorkingStopButtonProps) {
  return (
    <HStack className="acu-working-ring" data-working-ring="true">
      <IconButton
        label={label}
        tooltip={tooltip}
        variant="secondary"
        size="sm"
        icon={<Icon icon={Square} size="xsm" />}
        onClick={onStop}
      />
    </HStack>
  );
}
