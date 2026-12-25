import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Divider } from "@astryxdesign/core/Divider";
import { Grid } from "@astryxdesign/core/Grid";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Selector } from "@astryxdesign/core/Selector";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Token } from "@astryxdesign/core/Token";
import { VStack } from "@astryxdesign/core/VStack";
import type { FlowStepType } from "@speckit-studio/client/browser";
import { ArrowLeftRight, Check, Plus } from "lucide-react";
import type { RefObject } from "react";

export interface StepSelectOption {
  value: string;
  label: string;
}

export interface SdFlowStepComposerProps {
  composerRef?: RefObject<HTMLElement | null>;
  isEditing: boolean;
  editingBadgeLabel?: string;
  nextOrderPlaceholder: number;
  elOptions: readonly StepSelectOption[];
  relationshipOptions: readonly StepSelectOption[];
  hasMatchingRelationships: boolean;
  stepSource: string;
  stepTarget: string;
  stepType: FlowStepType;
  stepOrderText: string;
  stepLabel: string;
  stepRelationshipId: string;
  stepDesc: string;
  stepCondition: string;
  stepPayload: string;
  stepFailureNote: string;
  onChangeSource: (value: string) => void;
  onChangeTarget: (value: string) => void;
  onSwapEndpoints: () => void;
  onChangeStepType: (value: FlowStepType) => void;
  onChangeOrderText: (value: string) => void;
  onChangeStepLabel: (value: string) => void;
  onChangeRelationshipId: (value: string) => void;
  onChangeDesc: (value: string) => void;
  onChangeCondition: (value: string) => void;
  onChangePayload: (value: string) => void;
  onChangeFailureNote: (value: string) => void;
  onSave: () => void;
  onCancelEdit: () => void;
}

const STEP_TYPE_OPTIONS: Array<{ value: FlowStepType; label: string }> = [
  { value: "sequential", label: "Sequential" },
  { value: "async", label: "Async" },
  { value: "branch", label: "Branch" },
  { value: "parallel", label: "Parallel" },
];

export function SdFlowStepComposer({
  composerRef,
  isEditing,
  editingBadgeLabel,
  nextOrderPlaceholder,
  elOptions,
  relationshipOptions,
  hasMatchingRelationships,
  stepSource,
  stepTarget,
  stepType,
  stepOrderText,
  stepLabel,
  stepRelationshipId,
  stepDesc,
  stepCondition,
  stepPayload,
  stepFailureNote,
  onChangeSource,
  onChangeTarget,
  onSwapEndpoints,
  onChangeStepType,
  onChangeOrderText,
  onChangeStepLabel,
  onChangeRelationshipId,
  onChangeDesc,
  onChangeCondition,
  onChangePayload,
  onChangeFailureNote,
  onSave,
  onCancelEdit,
}: SdFlowStepComposerProps) {
  return (
    <Card
      padding={4}
      elevation="none"
      style={{
        border: isEditing
          ? "var(--border-width) solid var(--color-accent)"
          : "var(--border-width) solid var(--color-border)",
      }}
    >
      <VStack ref={composerRef} gap={3} width="100%">
        {/* Composer Header */}
        <HStack justify="between" align="center" width="100%" wrap="wrap" gap={2}>
          <HStack gap={2} align="center">
            <Text type="body" weight="semibold">
              {isEditing ? "Edit Step" : "Add Step"}
            </Text>
            {isEditing && editingBadgeLabel && (
              <Token label={`#${editingBadgeLabel}`} size="sm" color="blue" />
            )}
          </HStack>
          <HStack gap={1} align="center">
            <IconButton
              label="Swap source and target"
              tooltip="Swap source and target"
              size="sm"
              variant="ghost"
              icon={<Icon icon={ArrowLeftRight} size="xsm" />}
              onClick={onSwapEndpoints}
            />
            {isEditing && (
              <Button label="Cancel Edit" size="sm" variant="ghost" onClick={onCancelEdit} />
            )}
          </HStack>
        </HStack>

        {/* Row 1: Source & Target Endpoints */}
        <Grid columns={{ minWidth: 220, max: 2 }} gap={3} width="100%">
          <Selector
            label="Source"
            size="sm"
            width="100%"
            options={[...elOptions]}
            value={stepSource}
            onChange={(v) => {
              if (typeof v === "string") onChangeSource(v);
            }}
          />
          <Selector
            label="Target"
            size="sm"
            width="100%"
            options={[...elOptions]}
            value={stepTarget}
            onChange={(v) => {
              if (typeof v === "string") onChangeTarget(v);
            }}
          />
        </Grid>

        {/* Row 2: Type, Order, Label, Optional Connector */}
        <Grid
          columns={{ minWidth: 140, max: hasMatchingRelationships ? 4 : 3 }}
          gap={3}
          width="100%"
        >
          <Selector
            label="Step Type"
            size="sm"
            width="100%"
            options={STEP_TYPE_OPTIONS}
            value={stepType}
            onChange={(v) => typeof v === "string" && onChangeStepType(v as FlowStepType)}
          />
          <TextInput
            label="Order"
            size="sm"
            width="100%"
            value={stepOrderText}
            onChange={onChangeOrderText}
            placeholder={String(nextOrderPlaceholder)}
          />
          <TextInput
            label="Step Label"
            size="sm"
            width="100%"
            isOptional
            value={stepLabel}
            onChange={onChangeStepLabel}
            placeholder="e.g., 2a"
          />
          {hasMatchingRelationships && (
            <Selector
              label="Connector"
              size="sm"
              width="100%"
              options={[...relationshipOptions]}
              value={stepRelationshipId}
              onChange={(v) => typeof v === "string" && onChangeRelationshipId(v)}
            />
          )}
        </Grid>

        {/* Row 3: Narrative Description */}
        <TextInput
          label="Step Description"
          size="sm"
          width="100%"
          isRequired
          value={stepDesc}
          onChange={onChangeDesc}
          onEnter={onSave}
          placeholder="POST /orders — validate & authorize payment"
        />

        {/* Row 4: Explainer Metadata */}
        <Grid columns={{ minWidth: 200, max: 3 }} gap={3} width="100%">
          <TextInput
            label="Branch Condition"
            size="sm"
            width="100%"
            isOptional
            value={stepCondition}
            onChange={onChangeCondition}
            placeholder="e.g., Cache miss"
          />
          <TextInput
            label="Payload Summary"
            size="sm"
            width="100%"
            isOptional
            value={stepPayload}
            onChange={onChangePayload}
            placeholder="e.g., OrderCreatedEvent (orderId, total)"
          />
          <TextInput
            label="Failure / Fallback Note"
            size="sm"
            width="100%"
            isOptional
            value={stepFailureNote}
            onChange={onChangeFailureNote}
            placeholder="e.g., Retry 3x then route to DLQ"
          />
        </Grid>

        <Divider />

        {/* Footer Action Bar */}
        <HStack justify="between" align="center" width="100%" wrap="wrap" gap={2}>
          <Text type="supporting" size="xsm" color="secondary">
            {hasMatchingRelationships
              ? "Matching architecture connectors are available for this hop."
              : "Tip: Use labels like 2a / 2b with the same order for parallel or branch steps."}
          </Text>
          <HStack gap={2} align="center">
            {isEditing && (
              <Button label="Cancel" size="sm" variant="ghost" onClick={onCancelEdit} />
            )}
            <Button
              label={isEditing ? "Save Step" : "Add Step"}
              size="sm"
              variant="primary"
              isDisabled={!stepDesc.trim()}
              icon={<Icon icon={isEditing ? Check : Plus} size="xsm" />}
              onClick={onSave}
            />
          </HStack>
        </HStack>
      </VStack>
    </Card>
  );
}
