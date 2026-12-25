import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { ChatToolCalls, type ChatToolCallItem } from "@astryxdesign/core/Chat";
import { CodeBlock } from "@astryxdesign/core/CodeBlock";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { PanelRight } from "lucide-react";
import { memo, useMemo } from "react";
import type { AgentActivityPreviewMode } from "../../api";
import {
  formatHarnessDisplayName,
  presentToolCall,
  type PresentedToolCall,
  type ToolExecutionContext,
} from "../../acp/tool-call-presenter";
import type { StopReason, ToolCallFields } from "../../acp/types";
import { HarnessLogo } from "./harness-logo";
import { ToolCallImagePreview } from "./tool-call-image-preview";
import { useActivityDisclosureState } from "./use-activity-disclosure";

export interface ToolCallGroupProps {
  toolCallIds: readonly string[];
  toolCalls: Readonly<Record<string, ToolCallFields>>;
  isLive: boolean;
  stopReason?: StopReason;
  executionContext?: ToolExecutionContext;
  /** Optional override for the user's agent activity preview preference. */
  previewMode?: AgentActivityPreviewMode;
  /** Uncontrolled initial expansion state for multi-call groups (overrides previewMode when specified). */
  defaultIsExpanded?: boolean;
  /** Opens a delegated child session in the side-by-side inspection pane. */
  onInspectChildSession?: (childSessionId: string) => void;
}

/**
 * Deferred tool-call result detail component so `CodeBlock` and image preview trees only
 * instantiate when Astryx `ChatToolCalls` actually expands that specific row (`isDetailOpen`).
 */
const ToolCallResultDetail = memo(function ToolCallResultDetail({
  images,
  detail,
  delegation,
  projectId,
  onInspectChildSession,
}: {
  images?: PresentedToolCall["images"];
  detail?: PresentedToolCall["detail"];
  delegation?: PresentedToolCall["delegation"];
  projectId?: string;
  onInspectChildSession?: (childSessionId: string) => void;
}) {
  return (
    <VStack gap={2} paddingBlockStart={1.5} paddingBlockEnd={1.5} className="sk-tool-call-detail">
      {delegation && (
        <VStack
          gap={2}
          data-testid="delegated-tool-call-card"
          className="sk-delegated-tool-card"
        >
          <HStack justify="between" align="center" gap={2} wrap="wrap">
            <HStack align="center" gap={2} wrap="wrap">
              {delegation.agentId && <HarnessLogo harness={delegation.agentId} size="xsm" />}
              {(delegation.agentLabel || delegation.agentId) && (
                <Text type="label" weight="medium">
                  {delegation.agentLabel ?? formatHarnessDisplayName(delegation.agentId ?? "")}
                </Text>
              )}
              {delegation.role && delegation.role !== "general" && (
                <Badge label={delegation.role} variant="neutral" />
              )}
              {delegation.status && (
                <Badge
                  label={delegation.status}
                  variant={
                    delegation.status === "completed"
                      ? "success"
                      : delegation.status === "failed"
                        ? "error"
                        : delegation.status === "cancelled"
                          ? "warning"
                          : "neutral"
                  }
                />
              )}
            </HStack>
            {delegation.childSessionId && onInspectChildSession && (
              <Button
                label="Inspect child"
                size="sm"
                variant="secondary"
                icon={<Icon icon={PanelRight} size="xsm" />}
                onClick={() => onInspectChildSession(delegation.childSessionId!)}
              />
            )}
          </HStack>
          {delegation.summary && (
            <Text type="supporting" color="secondary">
              {delegation.summary}
            </Text>
          )}
          {delegation.error && (
            <Text type="supporting" color="secondary" className="sk-delegated-task-status-failed">
              {delegation.error}
            </Text>
          )}
        </VStack>
      )}
      {images && images.length > 0 && <ToolCallImagePreview images={images} projectId={projectId} />}
      {detail && (
        <CodeBlock
          code={detail.code}
          language={detail.language}
          isDiff={detail.isDiff}
          title={detail.title}
          maxHeight="50vh"
          size="sm"
          width="100%"
          hasCopyButton
        />
      )}
    </VStack>
  );
});

/**
 * Renders one or more consecutive ACP tool calls using Astryx `ChatToolCalls`.
 * A single call renders inline; multiple calls collapse into a summary header with the latest call
 * surfaced, expanding to reveal all calls and clickable height-bounded `CodeBlock` result previews.
 */
export const ToolCallGroup = memo(function ToolCallGroup({
  toolCallIds,
  toolCalls,
  isLive,
  stopReason,
  executionContext,
  previewMode,
  defaultIsExpanded,
  onInspectChildSession,
}: ToolCallGroupProps) {
  const [isExpanded, setIsExpanded] = useActivityDisclosureState({
    isLive,
    previewMode,
    defaultIsOpen: defaultIsExpanded,
  });
  const calls = useMemo<ChatToolCallItem[]>(() => {
    const seen = new Set<string>();
    const items: ChatToolCallItem[] = [];

    for (const id of toolCallIds) {
      if (seen.has(id)) continue;
      const call = toolCalls[id];
      if (!call) continue;
      seen.add(id);

      const presented = presentToolCall(call, { isLive, stopReason, context: executionContext });
      const hasImages = Boolean(presented.images && presented.images.length > 0);
      const hasDetail = Boolean(presented.detail);
      const hasDelegation = Boolean(presented.delegation);

      items.push({
        key: presented.key,
        name: presented.name,
        status: presented.status,
        ...(presented.target ? { target: presented.target } : {}),
        ...(presented.duration ? { duration: presented.duration } : {}),
        ...(presented.node ? { node: presented.node } : {}),
        ...(presented.additions !== undefined ? { additions: presented.additions } : {}),
        ...(presented.deletions !== undefined ? { deletions: presented.deletions } : {}),
        ...(presented.errorMessage ? { errorMessage: presented.errorMessage } : {}),
        ...(hasImages || hasDetail || hasDelegation
          ? {
              resultDetail: (
                <ToolCallResultDetail
                  images={presented.images}
                  detail={presented.detail}
                  delegation={presented.delegation}
                  projectId={executionContext?.projectId}
                  onInspectChildSession={onInspectChildSession}
                />
              ),
            }
          : {}),
      });
    }

    return items;
  }, [toolCallIds, toolCalls, isLive, stopReason, executionContext, onInspectChildSession]);

  if (calls.length === 0) return null;
  return (
    <VStack className="sk-tool-call-group">
      <ChatToolCalls calls={calls} isExpanded={isExpanded} onExpandedChange={setIsExpanded} />
    </VStack>
  );
});
