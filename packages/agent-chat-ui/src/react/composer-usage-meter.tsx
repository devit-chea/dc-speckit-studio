import { ProgressBar } from "@astryxdesign/core/ProgressBar";
import { Tooltip } from "@astryxdesign/core/Tooltip";
import { VStack } from "@astryxdesign/core/VStack";
import { formatTokens, type ComposerUsageInfo } from "../core/index.js";

/** Structural width of the context meter in the footer. */
const USAGE_METER_WIDTH = 56;
const USAGE_WARNING_RATIO = 0.8;

export interface ComposerUsageMeterProps {
  usage: ComposerUsageInfo | null;
  isWorking: boolean;
}

/** Context-window fill reported by the agent; shows an indeterminate bar while connecting/working with no usage yet. */
export function ComposerUsageMeter({ usage, isWorking }: ComposerUsageMeterProps) {
  if (!usage || usage.size <= 0) {
    return isWorking ? (
      <VStack width={USAGE_METER_WIDTH}>
        <ProgressBar label="Connecting" isLabelHidden isIndeterminate />
      </VStack>
    ) : null;
  }
  const ratio = usage.used / usage.size;
  const cost = usage.cost ? ` · ${usage.cost.amount.toFixed(2)} ${usage.cost.currency}` : "";
  return (
    <Tooltip
      content={`Context ${formatTokens(usage.used)} / ${formatTokens(usage.size)} tokens (${Math.round(ratio * 100)}%)${cost}`}
    >
      <VStack width={USAGE_METER_WIDTH}>
        <ProgressBar
          label="Context window used"
          isLabelHidden
          value={usage.used}
          max={usage.size}
          variant={ratio >= USAGE_WARNING_RATIO ? "warning" : "neutral"}
        />
      </VStack>
    </Tooltip>
  );
}
