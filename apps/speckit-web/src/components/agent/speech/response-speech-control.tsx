import { Button } from "@astryxdesign/core/Button";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { Spinner } from "@astryxdesign/core/Spinner";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { VisuallyHidden } from "@astryxdesign/core/VisuallyHidden";
import { Pause, Play, Square, Volume2 } from "lucide-react";
import { type RefObject, useId } from "react";
import { ReplySpeechHighlight } from "./reply-speech-highlight.js";
import { SpeechReadingIndicator } from "./speech-reading-indicator.js";
import { speechNoticeActionKind } from "./speech-view-model.js";
import { useResponseSpeech } from "./use-response-speech.js";

const MIN_WIDTH_ZERO_STYLE = { minWidth: 0, maxWidth: "100%" } as const;

export interface ResponseSpeechControlProps {
  replyKey: string;
  rawReplyMarkdown: string;
  /** Reply element whose prose should show the synchronized word highlight. */
  highlightRootRef?: RefObject<HTMLElement | null>;
}

const noticeActionKind = speechNoticeActionKind;

export function ResponseSpeechControl({
  replyKey,
  rawReplyMarkdown,
  highlightRootRef,
}: ResponseSpeechControlProps) {
  const { isEnabled, model, notice, actions, plan, active } = useResponseSpeech({ replyKey, rawReplyMarkdown });
  const descriptionId = useId();
  if (!isEnabled) return null;
  const isBusy = model.state === "preparing" || model.state === "playing" || model.state === "paused";
  // Completion/stop are terminal states already reflected by the reset control;
  // showing them as notices breaks the compact metadata footer layout.
  const visibleNotice =
    notice && notice.code !== "speech_completed" && notice.code !== "speech_stopped" ? notice : null;
  const noticeAction = visibleNotice ? noticeActionKind(visibleNotice) : null;
  const description = model.description;
  const primaryTooltip = description ?? model.primaryLabel;
  const handlePrimaryClick = () => {
    if (model.state === "unavailable") {
      actions.showAvailabilityNotice();
      return;
    }
    if (model.state === "no_prose" || model.state === "too_long" || model.state === "idle") {
      actions.play();
    }
  };

  return (
    <VStack gap={0.5} style={MIN_WIDTH_ZERO_STYLE} data-response-speech={model.state}>
      {highlightRootRef && (
        <ReplySpeechHighlight
          rootRef={highlightRootRef}
          replyKey={replyKey}
          active={active}
          plan={plan}
          enabled={isEnabled}
        />
      )}
      <HStack gap={1} align="center" wrap="wrap" style={MIN_WIDTH_ZERO_STYLE}>
        {!isBusy && (
          <Button
            label={model.primaryLabel}
            variant="ghost"
            size="sm"
            isIconOnly
            icon={<Icon icon={Volume2} size="sm" />}
            tooltip={primaryTooltip}
            aria-disabled={model.isUnavailable ? "true" : undefined}
            aria-describedby={description ? descriptionId : undefined}
            onClick={model.canActivate || model.state === "unavailable" ? handlePrimaryClick : undefined}
          />
        )}
        {model.state === "preparing" && (
          <>
            <Spinner size="sm" aria-label="Preparing to read aloud" />
            <Text type="supporting" color="secondary" role="status" aria-live="polite">
              Preparing to read aloud…
            </Text>
            <Button
              label="Cancel reading aloud"
              variant="ghost"
              size="sm"
              isIconOnly
              icon={<Icon icon={Square} size="sm" />}
              tooltip="Cancel reading aloud"
              onClick={actions.stop}
            />
          </>
        )}
        {model.state === "playing" && (
          <>
            <Button
              label="Pause reading response"
              variant="ghost"
              size="sm"
              isIconOnly
              icon={<Icon icon={Pause} size="sm" />}
              tooltip="Pause reading response"
              onClick={actions.pause}
            />
            <Button
              label="Stop reading response"
              variant="ghost"
              size="sm"
              isIconOnly
              icon={<Icon icon={Square} size="sm" />}
              tooltip="Stop reading response"
              onClick={actions.stop}
            />
            <SpeechReadingIndicator />
            <Text type="supporting" color="secondary" role="status" aria-live="polite">
              {model.statusText}
            </Text>
            {model.progressText && model.progressText !== model.statusText && (
              <Text type="supporting" color="secondary">
                {model.progressText}
              </Text>
            )}
          </>
        )}
        {model.state === "paused" && (
          <>
            <Button
              label="Resume reading response"
              variant="ghost"
              size="sm"
              isIconOnly
              icon={<Icon icon={Play} size="sm" />}
              tooltip="Resume reading response"
              onClick={actions.resume}
            />
            <Button
              label="Stop reading response"
              variant="ghost"
              size="sm"
              isIconOnly
              icon={<Icon icon={Square} size="sm" />}
              tooltip="Stop reading response"
              onClick={actions.stop}
            />
            <Text type="supporting" color="secondary" role="status" aria-live="polite">
              Paused
            </Text>
            {model.progressText && model.progressText !== "Paused" && (
              <Text type="supporting" color="secondary">
                {model.progressText}
              </Text>
            )}
          </>
        )}
      </HStack>
      {description && (
        <VisuallyHidden>
          <span id={descriptionId}>{description}</span>
        </VisuallyHidden>
      )}
      {visibleNotice && (
        <VStack gap={0.5} style={MIN_WIDTH_ZERO_STYLE} data-speech-notice={visibleNotice.kind}>
          <Text
            type="supporting"
            color="secondary"
            role={visibleNotice.kind === "error" ? "alert" : "status"}
            aria-live={visibleNotice.kind === "error" ? "assertive" : "polite"}
          >
            {visibleNotice.message}
          </Text>
          {visibleNotice.guidance && (
            <Text type="supporting" color="secondary">
              {visibleNotice.guidance}
            </Text>
          )}
          {(noticeAction || visibleNotice.dismissible) && (
            <HStack gap={1} align="center" wrap="wrap">
              {noticeAction === "check-again" && (
                <Button label="Check again" size="sm" variant="ghost" onClick={actions.checkAgain} />
              )}
              {noticeAction === "try-again" && (
                <Button label="Try again" size="sm" variant="ghost" onClick={actions.play} />
              )}
              {visibleNotice.dismissible && (
                <Button label="Dismiss" size="sm" variant="ghost" onClick={actions.dismissNotice} />
              )}
            </HStack>
          )}
        </VStack>
      )}
    </VStack>
  );
}
