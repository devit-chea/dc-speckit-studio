import { Badge } from "@astryxdesign/core/Badge";
import { Collapsible } from "@astryxdesign/core/Collapsible";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { StackItem } from "@astryxdesign/core/Layout";
import { Spinner } from "@astryxdesign/core/Spinner";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import type { AnimatedLayout } from "@astryxdesign/core/hooks";
import { Brain, CheckCircle2, XCircle } from "lucide-react";
import { memo } from "react";
import type { AgentActivityPreviewMode } from "../../api";
import type { ActivityStep } from "../../acp/conversation-blocks";
import { presentToolCall, type ToolExecutionContext } from "../../acp/tool-call-presenter";
import type { StopReason, ToolCallFields } from "../../acp/types";
import { ResolvedPermission } from "./permission-card";
import { ResolvedQuestion } from "./question-card";
import { ThinkingDisclosure } from "./thinking-disclosure";
import { ToolCallGroup } from "./tool-call-group";
import { useActivityDisclosureState } from "./use-activity-disclosure";
import { useLazyDisclosureMount } from "./use-lazy-disclosure";

const TRIGGER_ROW_STYLE = { minWidth: 0, maxWidth: "100%", width: "100%", overflow: "hidden" } as const;
const TRIGGER_LABEL_STYLE = { minWidth: 0, flex: "1 1 0%", overflow: "hidden" } as const;

export interface ActivitySummary {
  thoughtCount: number;
  toolCount: number;
  questionCount: number;
  permissionCount: number;
  failedCount: number;
  isActive: boolean;
  activeTool: ToolCallFields | null;
  label: string;
  endText: string | null;
  endTone: "secondary" | "error";
}

function plural(count: number, singular: string, pluralWord: string): string {
  return count === 1 ? `1 ${singular}` : `${count} ${pluralWord}`;
}

function resolveUniqueTools(
  steps: readonly ActivityStep[],
  toolCalls: Readonly<Record<string, ToolCallFields>>,
): ToolCallFields[] {
  const seen = new Set<string>();
  const resolved: ToolCallFields[] = [];
  for (const step of steps) {
    if (step.kind !== "tools") continue;
    for (const id of step.toolCallIds) {
      if (seen.has(id)) continue;
      const call = toolCalls[id];
      if (!call) continue;
      seen.add(id);
      resolved.push(call);
    }
  }
  return resolved;
}

function formatToolBrief(call: ToolCallFields, context: ToolExecutionContext | undefined): string {
  const presented = presentToolCall(call, { isLive: true, context });
  return presented.target ? `${presented.name} ${presented.target}` : presented.name;
}

/** Computes the activity toggle's status, primary summary label, and trailing detail text. */
export function summarizeActivity(
  steps: readonly ActivityStep[],
  toolCalls: Readonly<Record<string, ToolCallFields>>,
  options: { isLive: boolean; isTrailing: boolean; isExpanded?: boolean; executionContext?: ToolExecutionContext },
): ActivitySummary {
  const thoughtCount = steps.filter((s) => s.kind === "thought" && s.text.trim().length > 0).length;
  const resolvedTools = resolveUniqueTools(steps, toolCalls);
  const toolCount = resolvedTools.length;
  const questionCount = steps.filter((s) => s.kind === "question").length;
  const permissionCount = steps.filter((s) => s.kind === "permission").length;
  const failedCount = resolvedTools.filter((c) => c.status === "failed").length;

  const activeTool = options.isLive
    ? [...resolvedTools].reverse().find((c) => c.status === "in_progress" || c.status === "pending") ?? null
    : null;
  const lastStep = steps[steps.length - 1];
  const isThinkingNow = options.isLive && options.isTrailing && !activeTool && lastStep?.kind === "thought";
  const isActive = options.isLive && options.isTrailing && (Boolean(activeTool) || isThinkingNow);

  const countParts: string[] = [];
  if (thoughtCount > 0) countParts.push(plural(thoughtCount, "thought", "thoughts"));
  if (toolCount > 0) countParts.push(plural(toolCount, "tool", "tools"));
  if (questionCount > 0) countParts.push(plural(questionCount, "question", "questions"));
  if (permissionCount > 0) countParts.push(plural(permissionCount, "permission", "permissions"));
  const countSummary = countParts.join(" · ");

  if (isActive && !options.isExpanded) {
    const label = activeTool ? `Running ${formatToolBrief(activeTool, options.executionContext)}` : "Thinking…";
    const showEndCount = toolCount > 0 || thoughtCount > 1 || questionCount > 0 || permissionCount > 0;
    return {
      thoughtCount,
      toolCount,
      questionCount,
      permissionCount,
      failedCount,
      isActive: true,
      activeTool,
      label,
      endText: showEndCount ? countSummary : null,
      endTone: "secondary",
    };
  }

  let label: string;
  if (countParts.length > 1) {
    label = countSummary;
  } else if (thoughtCount > 0) {
    label = thoughtCount === 1 ? "Thinking" : plural(thoughtCount, "thought", "thoughts");
  } else if (toolCount === 1) {
    label = `1 tool · ${formatToolBrief(resolvedTools[0]!, options.executionContext)}`;
  } else if (toolCount > 0) {
    label = plural(toolCount, "tool", "tools");
  } else {
    label = countSummary;
  }

  return {
    thoughtCount,
    toolCount,
    questionCount,
    permissionCount,
    failedCount,
    isActive,
    activeTool: isActive ? activeTool : null,
    label,
    endText: failedCount > 0 ? `${failedCount} failed` : null,
    endTone: failedCount > 0 ? "error" : "secondary",
  };
}

function renderRootStatusIcon(summary: ActivitySummary, isExpanded: boolean) {
  if (summary.isActive) {
    if (isExpanded) return null;
    return <Spinner size="sm" aria-label={summary.activeTool ? "Running tool" : "Thinking"} />;
  }
  if (summary.failedCount > 0) {
    return <Icon icon={XCircle} size="xsm" color="error" />;
  }
  if (summary.toolCount > 0 || summary.questionCount > 0 || summary.permissionCount > 0) {
    return <Icon icon={CheckCircle2} size="xsm" color="success" />;
  }
  return <Icon icon={Brain} size="xsm" color="secondary" />;
}

export interface ActivityGroupProps {
  id: string;
  steps: readonly ActivityStep[];
  toolCalls: Readonly<Record<string, ToolCallFields>>;
  isLive: boolean;
  /** True when this activity block is the trailing step of an actively streaming turn. */
  isTrailing: boolean;
  stopReason?: StopReason;
  executionContext?: ToolExecutionContext;
  animatedLayout?: AnimatedLayout;
  /** Optional override for the user's agent activity preview preference. */
  previewMode?: AgentActivityPreviewMode;
  /** Uncontrolled initial open state for multi-step activity groups (overrides previewMode when specified). */
  defaultIsOpen?: boolean;
  /** Opens a delegated child session in the side-by-side inspection pane. */
  onInspectChildSession?: (childSessionId: string) => void;
}

/**
 * Keeps a contiguous sequence of agent thinking blocks and tool calls compact behind one
 * collapsible summary toggle with curved vertical branch connectors, while rendering every tool
 * step via Astryx `ChatToolCalls` + `CodeBlock`.
 *
 * - Tool-only runs render `ToolCallGroup` (`ChatToolCalls`) directly (single inline, multi collapsed).
 * - Single thought-only runs render `ThinkingDisclosure` directly.
 * - Multi-step runs (interleaved thoughts and tool calls) collapse into one summary header whose
 *   expanded children connect via curved vertical branch lines.
 */
export const ActivityGroup = memo(function ActivityGroup({
  steps,
  toolCalls,
  isLive,
  isTrailing,
  stopReason,
  executionContext,
  animatedLayout,
  previewMode,
  defaultIsOpen,
  onInspectChildSession,
}: ActivityGroupProps) {
  const [isOpen, setIsOpen] = useActivityDisclosureState({ isLive, previewMode, defaultIsOpen });
  const shouldRenderBranches = useLazyDisclosureMount(isOpen, animatedLayout !== undefined);
  const summary = summarizeActivity(steps, toolCalls, { isLive, isTrailing, isExpanded: isOpen, executionContext });
  if (
    summary.thoughtCount === 0 &&
    summary.toolCount === 0 &&
    summary.questionCount === 0 &&
    summary.permissionCount === 0
  ) {
    return null;
  }

  if (steps.length === 1 && steps[0]?.kind === "tools") {
    return (
      <ToolCallGroup
        toolCallIds={steps[0].toolCallIds}
        toolCalls={toolCalls}
        isLive={isLive}
        stopReason={stopReason}
        executionContext={executionContext}
        previewMode={previewMode}
        onInspectChildSession={onInspectChildSession}
      />
    );
  }

  if (steps.length === 1 && steps[0]?.kind === "thought") {
    return (
      <ThinkingDisclosure
        id={steps[0].id}
        text={steps[0].text}
        isLive={isLive}
        isTrailing={isTrailing}
        animatedLayout={animatedLayout}
        previewMode={previewMode}
      />
    );
  }

  if (steps.length === 1 && steps[0]?.kind === "question") {
    return <ResolvedQuestion item={steps[0]} animatedLayout={animatedLayout} />;
  }

  if (steps.length === 1 && steps[0]?.kind === "permission") {
    return (
      <ResolvedPermission
        item={steps[0]}
        toolCallRecord={toolCalls[steps[0].toolCall.toolCallId]}
        executionContext={executionContext}
        animatedLayout={animatedLayout}
      />
    );
  }

  const lastStepId = steps[steps.length - 1]?.id;

  return (
    <Collapsible
      className="sk-activity-group"
      isOpen={isOpen}
      onOpenChange={setIsOpen}
      chevronPosition="start"
      animatedLayout={animatedLayout}
      trigger={
        <HStack gap={1.5} align="center" justify="between" style={TRIGGER_ROW_STYLE}>
          <HStack gap={1.5} align="center" style={TRIGGER_LABEL_STYLE}>
            {renderRootStatusIcon(summary, isOpen)}
            <Text type="supporting" color="secondary" maxLines={1} hasTruncateTooltip>
              {summary.label}
            </Text>
          </HStack>
          {summary.endText && (
            <StackItem size="static">
              {summary.endTone === "error" ? (
                <Badge label={summary.endText} variant="error" />
              ) : (
                <Text type="supporting" color="secondary" textWrap="nowrap">
                  {summary.endText}
                </Text>
              )}
            </StackItem>
          )}
        </HStack>
      }
    >
      {shouldRenderBranches && (
        <VStack gap={0.5} paddingBlockStart={1} className="sk-activity-branch-list">
          {steps.map((step) => {
            if (step.kind === "thought") {
              if (step.text.trim().length === 0) return null;
              return (
                <VStack key={step.id} className="sk-activity-branch-item">
                  <ThinkingDisclosure
                    id={step.id}
                    text={step.text}
                    isLive={isLive}
                    isTrailing={isTrailing && step.id === lastStepId}
                    animatedLayout={animatedLayout}
                    previewMode={previewMode}
                  />
                </VStack>
              );
            }
            if (step.kind === "question") {
              return (
                <VStack key={step.id} className="sk-activity-branch-item">
                  <ResolvedQuestion item={step} animatedLayout={animatedLayout} />
                </VStack>
              );
            }
            if (step.kind === "permission") {
              return (
                <VStack key={step.id} className="sk-activity-branch-item">
                  <ResolvedPermission
                    item={step}
                    toolCallRecord={toolCalls[step.toolCall.toolCallId]}
                    executionContext={executionContext}
                    animatedLayout={animatedLayout}
                  />
                </VStack>
              );
            }
            return (
              <VStack key={step.id} className="sk-activity-branch-item">
                <ToolCallGroup
                  toolCallIds={step.toolCallIds}
                  toolCalls={toolCalls}
                  isLive={isLive}
                  stopReason={stopReason}
                  executionContext={executionContext}
                  previewMode={previewMode}
                  onInspectChildSession={onInspectChildSession}
                />
              </VStack>
            );
          })}
        </VStack>
      )}
    </Collapsible>
  );
});
