import { Button } from "@astryxdesign/core/Button";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { Spinner } from "@astryxdesign/core/Spinner";
import { Text } from "@astryxdesign/core/Text";
import { VisuallyHidden } from "@astryxdesign/core/VisuallyHidden";
import { VStack } from "@astryxdesign/core/VStack";
import { GripVertical, Pause, Play, Square, Volume2 } from "lucide-react";
import {
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { useSpeechController } from "../agent/speech/response-speech-provider.js";
import { SpeechReadingIndicator } from "../agent/speech/speech-reading-indicator.js";
import { SPEECH_MAX_DOCUMENT_CHARS } from "../agent/speech/speech-text.js";
import { speechNoticeActionKind, type SpeechControlModel } from "../agent/speech/speech-view-model.js";
import { useResponseSpeech, type ResponseSpeechView } from "../agent/speech/use-response-speech.js";
import {
  browserFloatingControlStorage,
  clampFloatingControlPosition,
  clearFloatingControlPosition,
  readFloatingControlPosition,
  writeFloatingControlPosition,
  type FloatingControlPosition,
} from "./document-read-aloud-position.js";

const MIN_WIDTH_ZERO_STYLE = { minWidth: 0, maxWidth: "100%" } as const;
const KEYBOARD_MOVE_STEP = 16;
const KEYBOARD_MOVE_STEP_LARGE = 48;

export interface DocumentReadAloud {
  /** True when the open Spaces document is eligible for document read-aloud UI. */
  enabled: boolean;
  /** True when the app-level speech provider is mounted (authenticated Spaces, not shared links). */
  available: boolean;
  speech: ResponseSpeechView;
}

export interface DocumentReadAloudInput {
  documentKey: string;
  content: string;
  enabled: boolean;
}

export function useDocumentReadAloud(input: DocumentReadAloudInput): DocumentReadAloud {
  const controller = useSpeechController();
  const speech = useResponseSpeech({
    replyKey: `document:${input.documentKey}`,
    rawReplyMarkdown: input.enabled ? input.content : "",
    maxChars: SPEECH_MAX_DOCUMENT_CHARS,
    persistSession: input.enabled,
  });
  return { enabled: input.enabled, available: controller !== null, speech };
}

function documentDescription(model: SpeechControlModel): string | undefined {
  if (model.state === "too_long") return "This document is too long to read aloud (over 100,000 characters).";
  if (model.state === "no_prose") return "This document has no readable text to speak.";
  if (model.state === "checking") return "Checking read-aloud availability";
  return model.description;
}

function progressTextForDocument(leafName: string, progressText: string | null): string | null {
  if (!progressText) return null;
  if (progressText === "Reading response aloud") return `Reading ${leafName} aloud`;
  if (progressText === "Paused") return `Paused ${leafName}`;
  if (progressText.startsWith("Reading")) {
    const suffix = progressText.slice("Reading".length).trim();
    return suffix ? `Reading ${leafName} ${suffix}` : `Reading ${leafName} aloud`;
  }
  if (progressText.startsWith("Paused")) {
    const suffix = progressText.slice("Paused".length).trim();
    return suffix ? `Paused ${leafName} ${suffix}` : `Paused ${leafName}`;
  }
  return progressText;
}

function statusTextForDocument(leafName: string, model: SpeechControlModel): string {
  if (model.state === "preparing") return "Preparing to read aloud…";
  if (model.state === "playing" || model.state === "paused") {
    return progressTextForDocument(leafName, model.progressText) ?? "Reading aloud";
  }
  if (model.state === "checking") return "Checking read-aloud availability";
  if (model.state === "unavailable") return "Read aloud unavailable";
  if (model.state === "no_prose") return "No readable text to speak";
  if (model.state === "too_long") return "Too long to read aloud";
  return "Read aloud";
}

interface DragState {
  pointerId: number;
  startX: number;
  startY: number;
  originX: number;
  originY: number;
  width: number;
  height: number;
}

export interface DocumentReadAloudFloatingControlProps {
  leafName: string;
  readAloud: DocumentReadAloud;
  autoScrollSuspended?: boolean;
  onResumeAutoScroll?: () => void;
}

/**
 * Draggable, viewport-level read-aloud control for Spaces. The user can move it
 * anywhere over the Spaces page; its position is remembered in localStorage.
 */
export function DocumentReadAloudFloatingControl({
  leafName,
  readAloud,
  autoScrollSuspended = false,
  onResumeAutoScroll,
}: DocumentReadAloudFloatingControlProps) {
  const { speech } = readAloud;
  const { model, notice, actions } = speech;
  const descriptionId = useId();
  const controlRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const positionRef = useRef<FloatingControlPosition | null>(null);
  const [position, setPositionState] = useState<FloatingControlPosition | null>(() =>
    readFloatingControlPosition(),
  );
  const [isDragging, setIsDragging] = useState(false);
  positionRef.current = position;

  const updatePosition = useCallback((next: FloatingControlPosition | null) => {
    positionRef.current = next;
    setPositionState(next);
  }, []);

  const clampCurrentPosition = useCallback(() => {
    const element = controlRef.current;
    const current = positionRef.current;
    if (!element || !current || typeof window === "undefined") return;
    const rect = element.getBoundingClientRect();
    const clamped = clampFloatingControlPosition(
      current,
      { width: rect.width || element.offsetWidth, height: rect.height || element.offsetHeight },
      { width: window.innerWidth, height: window.innerHeight },
    );
    if (clamped.x !== current.x || clamped.y !== current.y) {
      updatePosition(clamped);
      writeFloatingControlPosition(clamped);
    }
  }, [updatePosition]);

  useEffect(() => {
    clampCurrentPosition();
    if (typeof window === "undefined") return;
    window.addEventListener("resize", clampCurrentPosition);
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined" && controlRef.current) {
      observer = new ResizeObserver(clampCurrentPosition);
      observer.observe(controlRef.current);
    }
    return () => {
      window.removeEventListener("resize", clampCurrentPosition);
      observer?.disconnect();
    };
  }, [clampCurrentPosition]);

  const handleDragPointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    const element = controlRef.current;
    if (!element) return;
    const rect = element.getBoundingClientRect();
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: rect.left,
      originY: rect.top,
      width: rect.width,
      height: rect.height,
    };
    event.currentTarget.setPointerCapture?.(event.pointerId);
    updatePosition({ x: Math.round(rect.left), y: Math.round(rect.top) });
    setIsDragging(true);
    event.preventDefault();
  };

  const handleDragPointerMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId || typeof window === "undefined") return;
    event.preventDefault();
    const next = clampFloatingControlPosition(
      {
        x: drag.originX + (event.clientX - drag.startX),
        y: drag.originY + (event.clientY - drag.startY),
      },
      { width: drag.width, height: drag.height },
      { width: window.innerWidth, height: window.innerHeight },
    );
    updatePosition(next);
  };

  const finishDrag = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    setIsDragging(false);
    if (positionRef.current) writeFloatingControlPosition(positionRef.current);
  };

  const handleDragKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (typeof window === "undefined") return;
    const rect = controlRef.current?.getBoundingClientRect();
    if (!rect) return;
    const step = event.shiftKey ? KEYBOARD_MOVE_STEP_LARGE : KEYBOARD_MOVE_STEP;
    let dx = 0;
    let dy = 0;
    if (event.key === "ArrowLeft") dx = -step;
    else if (event.key === "ArrowRight") dx = step;
    else if (event.key === "ArrowUp") dy = -step;
    else if (event.key === "ArrowDown") dy = step;
    else return;
    event.preventDefault();
    const current = positionRef.current ?? { x: rect.left, y: rect.top };
    const next = clampFloatingControlPosition(
      { x: current.x + dx, y: current.y + dy },
      { width: rect.width, height: rect.height },
      { width: window.innerWidth, height: window.innerHeight },
    );
    updatePosition(next);
    writeFloatingControlPosition(next);
  };

  const resetPosition = () => {
    clearFloatingControlPosition(browserFloatingControlStorage());
    updatePosition(null);
  };


  if (!readAloud.enabled || !readAloud.available || !speech.isEnabled) return null;

  const readLabel = `Read ${leafName} aloud`;
  const description = documentDescription(model);
  const tooltip = description ?? readLabel;
  const statusText = statusTextForDocument(leafName, model);
  const handlePrimaryClick = () => {
    if (model.state === "unavailable") {
      actions.showAvailabilityNotice();
      return;
    }
    if (model.state === "idle" || model.state === "no_prose" || model.state === "too_long") {
      actions.play();
    }
  };
  const noticeAction = notice ? speechNoticeActionKind(notice) : null;
  const noticeMessage =
    notice?.code === "speech_no_prose"
      ? "This document has no readable text to speak."
      : notice?.code === "speech_too_long"
        ? "This document is too long to read aloud."
        : notice?.message;
  const showAutoScrollNotice = autoScrollSuspended && (model.state === "playing" || model.state === "paused");
  const visibleNotice =
    notice && notice.code !== "speech_completed" && notice.code !== "speech_stopped" ? notice : null;
  const showNotice = Boolean(visibleNotice && noticeMessage);
  const showFooter = showAutoScrollNotice || showNotice;
  const className = [
    "sk-read-aloud-float",
    position ? "sk-read-aloud-float--positioned" : "sk-read-aloud-float--default",
    isDragging ? "sk-read-aloud-float--dragging" : "",
  ]
    .filter(Boolean)
    .join(" ");
  const style = position ? { left: position.x, top: position.y } : undefined;

  const control = (
    <div
      ref={controlRef}
      className={className}
      style={style}
      role="region"
      aria-label="Read aloud control"
      data-document-speech-feedback={model.state}
    >
      <div className="sk-read-aloud-float__main">
        <button
          type="button"
          className="sk-read-aloud-float__handle"
          aria-label="Move read aloud control"
          title="Drag to move · Arrow keys move · Double-click to reset"
          onPointerDown={handleDragPointerDown}
          onPointerMove={handleDragPointerMove}
          onPointerUp={finishDrag}
          onPointerCancel={finishDrag}
          onKeyDown={handleDragKeyDown}
          onDoubleClick={resetPosition}
        >
          <Icon icon={GripVertical} size="xsm" color="secondary" />
        </button>

        {model.state === "playing" && <SpeechReadingIndicator />}

        <VStack gap={0} style={{ ...MIN_WIDTH_ZERO_STYLE, flex: 1 }}>
          <Text size="sm" weight="semibold" maxLines={1}>
            {leafName}
          </Text>
          <Text type="supporting" size="xsm" color="secondary" role="status" aria-live="polite">
            {statusText}
          </Text>
        </VStack>

        <HStack gap={0.5} align="center" style={{ flexShrink: 0 }}>
          {model.state === "preparing" && (
            <>
              <Spinner size="sm" aria-label="Preparing to read aloud" />
              <Button
                label="Cancel reading aloud"
                variant="ghost"
                size="sm"
                isIconOnly
                icon={<Icon icon={Square} size="xsm" />}
                tooltip="Cancel reading aloud"
                onClick={actions.stop}
              />
            </>
          )}
          {model.state === "playing" && (
            <>
              <Button
                label={`Pause reading ${leafName}`}
                variant="ghost"
                size="sm"
                isIconOnly
                icon={<Icon icon={Pause} size="xsm" />}
                tooltip={`Pause reading ${leafName}`}
                onClick={actions.pause}
              />
              <Button
                label={`Stop reading ${leafName}`}
                variant="ghost"
                size="sm"
                isIconOnly
                icon={<Icon icon={Square} size="xsm" />}
                tooltip={`Stop reading ${leafName}`}
                onClick={actions.stop}
              />
            </>
          )}
          {model.state === "paused" && (
            <>
              <Button
                label={`Resume reading ${leafName}`}
                variant="primary"
                size="sm"
                isIconOnly
                icon={<Icon icon={Play} size="xsm" />}
                tooltip={`Resume reading ${leafName}`}
                onClick={actions.resume}
              />
              <Button
                label={`Stop reading ${leafName}`}
                variant="ghost"
                size="sm"
                isIconOnly
                icon={<Icon icon={Square} size="xsm" />}
                tooltip={`Stop reading ${leafName}`}
                onClick={actions.stop}
              />
            </>
          )}
          {(model.state === "idle" ||
            model.state === "checking" ||
            model.state === "unavailable" ||
            model.state === "no_prose" ||
            model.state === "too_long") && (
            <Button
              label={readLabel}
              variant="primary"
              size="sm"
              isIconOnly
              icon={<Icon icon={Volume2} size="xsm" />}
              tooltip={tooltip}
              aria-disabled={model.isUnavailable ? "true" : undefined}
              aria-describedby={description ? descriptionId : undefined}
              onClick={model.state === "checking" ? undefined : handlePrimaryClick}
            />
          )}
        </HStack>
      </div>

      {showFooter && (
        <div className="sk-read-aloud-float__footer">
          {showAutoScrollNotice && onResumeAutoScroll && (
            <HStack gap={1} align="center" wrap="wrap" role="status" aria-live="polite">
              <Text type="supporting" size="xsm" color="secondary">
                Auto-scroll paused while you scroll — resumes automatically.
              </Text>
              <Button label="Resume auto-scroll" size="sm" variant="ghost" onClick={onResumeAutoScroll} />
            </HStack>
          )}
          {showNotice && visibleNotice && noticeMessage && (
            <VStack gap={0.5} style={MIN_WIDTH_ZERO_STYLE} data-document-speech-notice={visibleNotice.kind}>
              <Text
                type="supporting"
                size="xsm"
                color="secondary"
                role={visibleNotice.kind === "error" ? "alert" : "status"}
                aria-live={visibleNotice.kind === "error" ? "assertive" : "polite"}
              >
                {noticeMessage}
              </Text>
              {visibleNotice.guidance && (
                <Text type="supporting" size="xsm" color="secondary">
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
        </div>
      )}

      {description && (
        <VisuallyHidden>
          <span id={descriptionId}>{description}</span>
        </VisuallyHidden>
      )}
    </div>
  );
  return typeof document !== "undefined" ? createPortal(control, document.body) : control;
}
