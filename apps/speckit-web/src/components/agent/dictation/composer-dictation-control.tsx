import { ChatDictationButton } from "@astryxdesign/core/Chat";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Tooltip } from "@astryxdesign/core/Tooltip";
import { X } from "lucide-react";
import { buildDictationButtonModel } from "./dictation-view-model.js";
import { useDictationController } from "./dictation-provider.js";
import { useVoiceDictationEnabled } from "./dictation-settings.js";
import { useDictationSnapshot, useReducedMotion } from "./use-composer-dictation.js";

export interface ComposerDictationControlProps {
  ownerId: string;
  canDictate: boolean;
  isCompact?: boolean;
}

export function ComposerDictationControl({ ownerId, canDictate, isCompact = false }: ComposerDictationControlProps) {
  const isEnabled = useVoiceDictationEnabled();
  const controller = useDictationController();
  const snapshot = useDictationSnapshot();
  const reducedMotion = useReducedMotion();
  if (!isEnabled) return null;
  const activePhase =
    snapshot.phase === "starting" || snapshot.phase === "recording" || snapshot.phase === "transcribing";
  const hasOtherActive = activePhase && snapshot.ownerId !== null && snapshot.ownerId !== ownerId;
  const model = buildDictationButtonModel({
    snapshot,
    localEnabled: canDictate,
    hasOtherActive,
    reducedMotion,
    onToggle: () => controller?.toggle(ownerId),
  });
  const size = isCompact ? "sm" : "md";

  return (
    <HStack gap={1} align="center">
      <Tooltip content={model.tooltip}>
        <ChatDictationButton
          dictation={model.dictation}
          size={size}
          isHiddenWhenUnsupported={false}
          label={model.label}
        />
      </Tooltip>
      {model.showCancel && (
        <Tooltip content="Cancel voice dictation">
          <IconButton
            label="Cancel voice dictation"
            tooltip="Cancel voice dictation"
            size={size}
            variant="ghost"
            icon={<Icon icon={X} size="sm" />}
            onClick={() => void controller?.cancel(ownerId)}
          />
        </Tooltip>
      )}
    </HStack>
  );
}
