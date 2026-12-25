import { Button } from "@astryxdesign/core/Button";
import { HStack } from "@astryxdesign/core/HStack";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { VisuallyHidden } from "@astryxdesign/core/VisuallyHidden";
import { useEffect, useRef, useState } from "react";
import { capabilityGuidance, capabilityMessage } from "./dictation-view-model.js";
import { useDictationController } from "./dictation-provider.js";
import { useVoiceDictationEnabled } from "./dictation-settings.js";
import { useDictationSnapshot } from "./use-composer-dictation.js";

export interface ComposerDictationFeedbackProps {
  ownerId: string;
  canDictate: boolean;
  isCompact?: boolean;
}

export function ComposerDictationFeedback({ ownerId, canDictate, isCompact = false }: ComposerDictationFeedbackProps) {
  const isEnabled = useVoiceDictationEnabled();
  const controller = useDictationController();
  const snapshot = useDictationSnapshot();
  const activePhase =
    snapshot.phase === "starting" || snapshot.phase === "recording" || snapshot.phase === "transcribing";
  const ownsActive = activePhase && snapshot.ownerId === ownerId;
  const [insertedAnnouncement, setInsertedAnnouncement] = useState("");
  const previousPhaseRef = useRef(snapshot.phase);

  useEffect(() => {
    const previous = previousPhaseRef.current;
    previousPhaseRef.current = snapshot.phase;
    if (
      (previous === "recording" || previous === "transcribing") &&
      snapshot.phase === "idle" &&
      snapshot.notice === null
    ) {
      setInsertedAnnouncement("Dictation inserted.");
    } else if (snapshot.phase !== "idle") {
      setInsertedAnnouncement("");
    }
  }, [snapshot.phase, snapshot.notice]);

  if (!isEnabled) return null;

  const capabilities = snapshot.capabilities;
  const unavailable = capabilities !== null && !capabilities.available;
  const unavailableMessage = capabilityMessage(capabilities);
  const unavailableGuidance = capabilityGuidance(capabilities);
  const busyInOther = activePhase && snapshot.ownerId !== null && snapshot.ownerId !== ownerId;
  const buttonSize = isCompact ? "sm" : "md";

  return (
    <VStack gap={0.5} width="100%" role="region" aria-label="Voice dictation status">
      {busyInOther && (
        <Text type="supporting" color="secondary" role="status">
          Dictation is active in another composer.
        </Text>
      )}
      {!canDictate && !ownsActive && (
        <Text type="supporting" color="secondary" role="status">
          Voice dictation is unavailable while the composer is read-only or disabled.
        </Text>
      )}
      {!busyInOther && unavailable && (
        <VStack gap={0.5} width="100%">
          <Text type="supporting" color="secondary" role="status">
            {unavailableMessage}
          </Text>
          {unavailableGuidance && (
            <Text type="supporting" color="secondary">
              {unavailableGuidance}
            </Text>
          )}
          <HStack gap={1} align="center" wrap="wrap">
            <Button
              label="Check again"
              size={buttonSize}
              variant="ghost"
              onClick={() => void controller?.refreshCapabilities()}
            />
          </HStack>
        </VStack>
      )}
      {snapshot.notice && (
        <VStack gap={0.5} width="100%">
          <Text
            type="supporting"
            color="secondary"
            role={snapshot.notice.kind === "error" ? "alert" : "status"}
            aria-live={snapshot.notice.kind === "error" ? "assertive" : "polite"}
          >
            {snapshot.notice.text}
          </Text>
          {snapshot.notice.guidance && (
            <Text type="supporting" color="secondary">
              {snapshot.notice.guidance}
            </Text>
          )}
          <HStack gap={1} align="center" wrap="wrap">
            {snapshot.notice.canRetry && (
              <Button
                label="Try again"
                size={buttonSize}
                variant="ghost"
                onClick={() => {
                  if (snapshot.capabilities?.available) controller?.retry(ownerId);
                  else void controller?.refreshCapabilities();
                }}
              />
            )}
            {snapshot.notice.dismissible && (
              <Button
                label="Dismiss"
                size={buttonSize}
                variant="ghost"
                onClick={() => controller?.dismissNotice()}
              />
            )}
          </HStack>
        </VStack>
      )}
      <VisuallyHidden>
        <span role="status" aria-live="polite">
          {insertedAnnouncement}
        </span>
      </VisuallyHidden>
    </VStack>
  );
}
