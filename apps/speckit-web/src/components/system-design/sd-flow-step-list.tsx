import { Button } from "@astryxdesign/core/Button";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Section } from "@astryxdesign/core/Section";
import { Text } from "@astryxdesign/core/Text";
import { Token } from "@astryxdesign/core/Token";
import { VStack } from "@astryxdesign/core/VStack";
import type {
  ArchitectureElementRecord,
  ArchitectureRelationshipRecord,
  FlowStepType,
  RuntimeFlowStepRecord,
} from "@speckit-studio/client/browser";
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Braces,
  GitBranch,
  Pencil,
  Plus,
  ShieldAlert,
  Trash2,
  Workflow,
} from "lucide-react";

export interface SdFlowStepListProps {
  steps: readonly RuntimeFlowStepRecord[];
  elById: ReadonlyMap<string, ArchitectureElementRecord>;
  relById: ReadonlyMap<string, ArchitectureRelationshipRecord>;
  editingStepId: string | null;
  isReadonly: boolean;
  onMoveStep: (index: number, delta: -1 | 1) => void;
  onEditStep: (step: RuntimeFlowStepRecord) => void;
  onDeleteStep: (stepId: string) => void;
  onJumpToComposer?: () => void;
}

const STEP_TYPE_COLOR: Record<FlowStepType, "gray" | "purple" | "orange" | "teal"> = {
  sequential: "gray",
  async: "purple",
  branch: "orange",
  parallel: "teal",
};

const STEP_TYPE_LABEL: Record<FlowStepType, string> = {
  sequential: "Sequential",
  async: "Async",
  branch: "Branch",
  parallel: "Parallel",
};

export function SdFlowStepList({
  steps,
  elById,
  relById,
  editingStepId,
  isReadonly,
  onMoveStep,
  onEditStep,
  onDeleteStep,
  onJumpToComposer,
}: SdFlowStepListProps) {
  if (steps.length === 0) {
    return (
      <Section variant="muted" padding={5} dividers={["top", "bottom"]}>
        <EmptyState
          isCompact
          icon={<Icon icon={Workflow} size="lg" />}
          title="No execution steps yet"
          description="Trace ordered hops, async fanouts, branch conditions, and failure fallbacks below — or ask the System Design agent to draft this flow."
          actions={
            !isReadonly && onJumpToComposer ? (
              <Button
                label="Add First Step"
                size="sm"
                variant="primary"
                icon={<Icon icon={Plus} size="xsm" />}
                onClick={onJumpToComposer}
              />
            ) : undefined
          }
        />
      </Section>
    );
  }

  return (
    <VStack
      gap={0}
      width="100%"
      style={{
        border: "var(--border-width) solid var(--color-border)",
        borderRadius: "var(--radius-container)",
        backgroundColor: "var(--color-background-card)",
        overflow: "hidden",
      }}
      aria-label="Flow execution steps"
    >
      {steps.map((st, idx) => {
        const matchedRel = st.relationshipId ? relById.get(st.relationshipId) : undefined;
        const sourceName = elById.get(st.sourceElementId)?.name ?? st.sourceElementId;
        const targetName = elById.get(st.targetElementId)?.name ?? st.targetElementId;
        const stepBadgeText = st.stepLabel || String(st.stepOrder);
        const isEditing = editingStepId === st.id;
        const isLast = idx === steps.length - 1;
        const hasMetadata = Boolean(st.payloadSummary || st.failureModeNote);

        return (
          <HStack
            key={st.id}
            align="stretch"
            gap={3}
            paddingInline={4}
            width="100%"
            style={{
              backgroundColor: isEditing ? "var(--color-background-surface)" : undefined,
              boxShadow: isEditing
                ? "inset var(--spacing-1) 0 0 var(--color-accent)"
                : undefined,
            }}
          >
            {/* Timeline spine & numbered step marker */}
            <VStack
              align="center"
              gap={0}
              paddingBlockStart={3}
              paddingBlockEnd={isLast ? 3 : 0}
              style={{ width: "var(--spacing-8)", flexShrink: 0 }}
            >
              <HStack
                align="center"
                justify="center"
                style={{
                  minWidth: "var(--spacing-7)",
                  height: "var(--spacing-7)",
                  paddingInline: "var(--spacing-1-5)",
                  borderRadius: "var(--radius-full)",
                  backgroundColor: isEditing
                    ? "var(--color-accent)"
                    : "var(--color-background-muted)",
                  border: isEditing
                    ? "var(--border-width) solid var(--color-accent)"
                    : "var(--border-width) solid var(--color-border-emphasized)",
                  color: isEditing
                    ? "var(--color-on-accent)"
                    : "var(--color-text-primary)",
                  flexShrink: 0,
                }}
              >
                <Text
                  type="code"
                  size="xsm"
                  weight="semibold"
                  color="inherit"
                  hasTabularNumbers
                >
                  {stepBadgeText}
                </Text>
              </HStack>
              {!isLast && (
                <VStack
                  style={{
                    flex: 1,
                    width: "var(--border-width)",
                    minHeight: "var(--spacing-4)",
                    marginTop: "var(--spacing-1)",
                    backgroundColor: "var(--color-border-emphasized)",
                  }}
                />
              )}
            </VStack>

            {/* Step body */}
            <VStack
              gap={1.5}
              paddingBlock={3}
              style={{
                flex: 1,
                minWidth: 0,
                borderBottom: isLast ? undefined : "var(--border-width) solid var(--color-border)",
              }}
            >
              {/* Primary hop line + semantic tokens */}
              <HStack justify="between" align="start" gap={2} width="100%">
                <HStack gap={1.5} align="center" wrap="wrap" style={{ flex: 1, minWidth: 0 }}>
                  <HStack gap={1} align="center" wrap="wrap">
                    <Text type="body" weight="semibold">
                      {sourceName}
                    </Text>
                    <Icon icon={ArrowRight} size="xsm" />
                    <Text type="body" weight="semibold">
                      {targetName}
                    </Text>
                  </HStack>
                  {matchedRel?.protocol && (
                    <Token label={matchedRel.protocol} size="sm" color="cyan" />
                  )}
                  <Token
                    label={STEP_TYPE_LABEL[st.stepType] ?? st.stepType}
                    size="sm"
                    color={STEP_TYPE_COLOR[st.stepType] ?? "gray"}
                  />
                  {st.conditionLabel && (
                    <Token
                      label={`If: ${st.conditionLabel}`}
                      size="sm"
                      color="yellow"
                      icon={<Icon icon={GitBranch} size="xsm" />}
                    />
                  )}
                  {isEditing && <Token label="Editing" size="sm" color="blue" />}
                </HStack>

                {!isReadonly && (
                  <HStack gap={0.5} align="center" style={{ flexShrink: 0 }}>
                    <IconButton
                      label={`Move step ${stepBadgeText} up`}
                      tooltip="Move up"
                      size="sm"
                      variant="ghost"
                      isDisabled={idx === 0}
                      icon={<Icon icon={ArrowUp} size="xsm" />}
                      onClick={() => onMoveStep(idx, -1)}
                    />
                    <IconButton
                      label={`Move step ${stepBadgeText} down`}
                      tooltip="Move down"
                      size="sm"
                      variant="ghost"
                      isDisabled={isLast}
                      icon={<Icon icon={ArrowDown} size="xsm" />}
                      onClick={() => onMoveStep(idx, 1)}
                    />
                    <IconButton
                      label={`Edit step ${stepBadgeText}`}
                      tooltip="Edit step"
                      size="sm"
                      variant={isEditing ? "secondary" : "ghost"}
                      icon={<Icon icon={Pencil} size="xsm" />}
                      onClick={() => onEditStep(st)}
                    />
                    <IconButton
                      label={`Delete step ${stepBadgeText}`}
                      tooltip="Delete step"
                      size="sm"
                      variant="ghost"
                      icon={<Icon icon={Trash2} size="xsm" />}
                      onClick={() => onDeleteStep(st.id)}
                    />
                  </HStack>
                )}
              </HStack>

              {/* Step narrative */}
              <Text type="supporting" color="secondary">
                {st.description}
              </Text>

              {/* Structured explainer metadata */}
              {hasMetadata && (
                <HStack
                  gap={3}
                  wrap="wrap"
                  paddingInline={2}
                  paddingBlock={1.5}
                  style={{
                    backgroundColor: "var(--color-background-body)",
                    border: "var(--border-width) solid var(--color-border)",
                    borderRadius: "var(--radius-element)",
                  }}
                >
                  {st.payloadSummary && (
                    <HStack gap={1} align="center">
                      <Icon icon={Braces} size="xsm" />
                      <Text type="supporting" size="xsm" weight="medium" color="secondary">
                        Payload:
                      </Text>
                      <Text type="code" size="xsm">
                        {st.payloadSummary}
                      </Text>
                    </HStack>
                  )}
                  {st.failureModeNote && (
                    <HStack gap={1} align="center">
                      <Icon icon={ShieldAlert} size="xsm" />
                      <Text type="supporting" size="xsm" weight="medium" color="secondary">
                        Failure / Fallback:
                      </Text>
                      <Text type="supporting" size="xsm" color="secondary">
                        {st.failureModeNote}
                      </Text>
                    </HStack>
                  )}
                </HStack>
              )}
            </VStack>
          </HStack>
        );
      })}
    </VStack>
  );
}
