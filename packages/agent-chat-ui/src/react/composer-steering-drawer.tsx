import { Badge } from "@astryxdesign/core/Badge";
import { ChatComposerDrawer } from "@astryxdesign/core/Chat";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { StackItem } from "@astryxdesign/core/Layout";
import { Spinner } from "@astryxdesign/core/Spinner";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { CornerDownLeft, Image, Pencil, X } from "lucide-react";
import type { ComposerSteerItem } from "../core/index.js";

export interface ComposerSteeringDrawerProps {
  items: readonly ComposerSteerItem[];
  /** True while the active turn is paused waiting for a permission approval or agent question. */
  isBlockedByInteraction?: boolean;
  /** Disables edit/submit/cancel actions (e.g. read-only or ended session). */
  isDisabled?: boolean;
  /** Returns a queued (`pending`) steering item back to the composer for editing. */
  onEditItem?: (id: string) => void;
  onSubmitItem?: (id: string) => void;
  onCancelItem?: (id: string) => void;
}

const ROW_CONTENT_STYLE = { minWidth: 0 } as const;

function summarizeSteerText(text: string, imageCount: number): string {
  const trimmed = text.trim();
  if (trimmed.length > 0) return trimmed;
  if (imageCount === 1) return "1 image attachment";
  if (imageCount > 1) return `${imageCount} image attachments`;
  return "Steering message";
}

/**
 * Renders unsubmitted steering queue items inside the ChatComposer drawer slot.
 * Each pending item supports Edit, immediate Submit, and Cancel actions.
 */
export function ComposerSteeringDrawer({
  items,
  isBlockedByInteraction = false,
  isDisabled = false,
  onEditItem,
  onSubmitItem,
  onCancelItem,
}: ComposerSteeringDrawerProps) {
  if (items.length === 0) return null;

  const label = items.length === 1 ? "Queued steering message" : "Queued steering messages";

  return (
    <ChatComposerDrawer count={items.length} label={label} data-steering-drawer="true">
      <VStack gap={1.5} width="100%">
        {items.map((item) => {
          const imageCount = item.imageCount ?? 0;
          const displayText = summarizeSteerText(item.text, imageCount);
          const hasTextAndImages = item.text.trim().length > 0 && imageCount > 0;
          const isPending = item.status === "pending";
          const isSubmitting = item.status === "submitting";
          const isSubmitDisabled = isDisabled || isBlockedByInteraction;
          const helperText = isPending
            ? (item.error ?? (isBlockedByInteraction ? "Answer the pending permission or question to steer now" : null))
            : null;

          return (
            <HStack
              key={item.id}
              gap={2}
              align="center"
              justify="between"
              width="100%"
              data-steer-item-id={item.id}
              data-steer-status={item.status}
            >
              <StackItem size="fill" style={ROW_CONTENT_STYLE}>
                <VStack gap={0.5} style={ROW_CONTENT_STYLE}>
                  <HStack gap={1.5} align="center" style={ROW_CONTENT_STYLE}>
                    {isSubmitting ? (
                      <HStack gap={1} align="center">
                        <Spinner size="sm" aria-label="Sending steering message" />
                        <Badge label="Sending…" variant="neutral" />
                      </HStack>
                    ) : (
                      <Badge label={item.error ? "Not sent" : "Queued"} variant={item.error ? "error" : "neutral"} />
                    )}
                    <StackItem size="fill" style={ROW_CONTENT_STYLE}>
                      <Text maxLines={2} hasTruncateTooltip>
                        {displayText}
                      </Text>
                    </StackItem>
                    {hasTextAndImages && (
                      <HStack gap={0.5} align="center">
                        <Icon icon={Image} size="xsm" color="secondary" />
                        <Text type="supporting" color="secondary">
                          {imageCount}
                        </Text>
                      </HStack>
                    )}
                  </HStack>
                  {helperText && (
                    <Text type="supporting" color="secondary" maxLines={2}>
                      {helperText}
                    </Text>
                  )}
                </VStack>
              </StackItem>
              {isPending ? (
                <HStack gap={0.5} align="center">
                  <IconButton
                    icon={<Icon icon={Pencil} size="xsm" />}
                    label="Edit steering message"
                    tooltip="Edit in composer"
                    size="sm"
                    variant="ghost"
                    isDisabled={isDisabled}
                    onClick={() => onEditItem?.(item.id)}
                  />
                  <IconButton
                    icon={<Icon icon={CornerDownLeft} size="xsm" />}
                    label="Submit steering message"
                    tooltip={
                      isBlockedByInteraction
                        ? "Answer the pending permission or question before submitting"
                        : "Submit steering message now"
                    }
                    size="sm"
                    variant="ghost"
                    isDisabled={isSubmitDisabled}
                    onClick={() => onSubmitItem?.(item.id)}
                  />
                  <IconButton
                    icon={<Icon icon={X} size="xsm" />}
                    label="Cancel steering message"
                    tooltip="Cancel steering message"
                    size="sm"
                    variant="ghost"
                    isDisabled={isDisabled}
                    onClick={() => onCancelItem?.(item.id)}
                  />
                </HStack>
              ) : null}
            </HStack>
          );
        })}
      </VStack>
    </ChatComposerDrawer>
  );
}
