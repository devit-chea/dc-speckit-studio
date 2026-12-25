import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import {
  Layout,
  LayoutContent,
  LayoutFooter,
  LayoutHeader,
  LayoutPanel,
} from "@astryxdesign/core/Layout";
import { List, ListItem } from "@astryxdesign/core/List";
import { Selector } from "@astryxdesign/core/Selector";
import { Text } from "@astryxdesign/core/Text";
import { TextArea } from "@astryxdesign/core/TextArea";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Token } from "@astryxdesign/core/Token";
import { VStack } from "@astryxdesign/core/VStack";
import type {
  CanonicalSystemDesignDocument,
  FlowStepType,
  RuntimeFlowStepRecord,
  SdFlowStepInput,
  SystemDesignMutationOp,
} from "@speckit-studio/client/browser";
import { Pencil, Play, Plus, Presentation, Search, Trash2, Workflow } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { SdFlowStepComposer } from "./sd-flow-step-composer";
import { SdFlowStepList } from "./sd-flow-step-list";

export interface SdFlowsPanelProps {
  model: CanonicalSystemDesignDocument;
  isReadonly: boolean;
  onApplyOperations: (
    ops: SystemDesignMutationOp[],
    opts?: { label?: string; confirmDestructive?: boolean },
  ) => Promise<unknown>;
  onOpenFlowOnCanvas: (flowId: string, opts?: { autoPlay?: boolean }) => void;
}

const COMPACT_BREAKPOINT_PX = 780;

export function SdFlowsPanel({
  model,
  isReadonly,
  onApplyOperations,
  onOpenFlowOnCanvas,
}: SdFlowsPanelProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const composerRef = useRef<HTMLElement | null>(null);
  const [isCompactLayout, setIsCompactLayout] = useState(false);

  // Flow selection & search state
  const [selectedFlowId, setSelectedFlowId] = useState<string | null>(
    model.runtimeFlows[0]?.id ?? null,
  );
  const [pendingFlowKey, setPendingFlowKey] = useState<string | null>(null);
  const [flowQuery, setFlowQuery] = useState("");

  // Flow lifecycle dialogs
  const [flowDialogMode, setFlowDialogMode] = useState<"create" | "edit" | null>(null);
  const [flowNameDraft, setFlowNameDraft] = useState("");
  const [flowDescDraft, setFlowDescDraft] = useState("");
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);

  // Step creation / inline edit form state
  const [editingStepId, setEditingStepId] = useState<string | null>(null);
  const [stepOrderText, setStepOrderText] = useState("");
  const [stepLabel, setStepLabel] = useState("");
  const [stepSource, setStepSource] = useState(model.elements[0]?.key ?? "");
  const [stepTarget, setStepTarget] = useState(
    model.elements[1]?.key ?? model.elements[0]?.key ?? "",
  );
  const [stepRelationshipId, setStepRelationshipId] = useState<string>("");
  const [stepDesc, setStepDesc] = useState("");
  const [stepType, setStepType] = useState<FlowStepType>("sequential");
  const [stepCondition, setStepCondition] = useState("");
  const [stepPayload, setStepPayload] = useState("");
  const [stepFailureNote, setStepFailureNote] = useState("");

  // Track container width so the split pane collapses gracefully even when outer sidebars are open
  useEffect(() => {
    const node = rootRef.current;
    if (!node || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width;
      if (typeof width === "number" && width > 0) {
        setIsCompactLayout(width < COMPACT_BREAKPOINT_PX);
      }
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  // Auto-select newly created flow once it arrives in model.runtimeFlows
  useEffect(() => {
    if (!pendingFlowKey) return;
    const created = model.runtimeFlows.find((f) => f.key === pendingFlowKey);
    if (created) {
      setSelectedFlowId(created.id);
      setPendingFlowKey(null);
    }
  }, [model.runtimeFlows, pendingFlowKey]);

  const activeFlow =
    model.runtimeFlows.find((f) => f.id === selectedFlowId) ?? model.runtimeFlows[0] ?? null;

  const elById = useMemo(() => new Map(model.elements.map((e) => [e.id, e])), [model.elements]);
  const elByKey = useMemo(() => new Map(model.elements.map((e) => [e.key, e])), [model.elements]);
  const relById = useMemo(
    () => new Map(model.relationships.map((r) => [r.id, r])),
    [model.relationships],
  );
  const elOptions = useMemo(
    () => model.elements.map((e) => ({ value: e.key, label: `${e.name} (${e.key})` })),
    [model.elements],
  );

  // Keep source/target synced when elements load or change
  useEffect(() => {
    if (model.elements.length === 0) return;
    if (!stepSource || !elByKey.has(stepSource)) {
      setStepSource(model.elements[0]!.key);
    }
    if (!stepTarget || !elByKey.has(stepTarget)) {
      setStepTarget(model.elements[1]?.key ?? model.elements[0]!.key);
    }
  }, [model.elements, elByKey, stepSource, stepTarget]);

  const filteredFlows = useMemo(() => {
    const q = flowQuery.trim().toLowerCase();
    if (!q) return model.runtimeFlows;
    return model.runtimeFlows.filter((fl) => {
      if (fl.name.toLowerCase().includes(q) || fl.description.toLowerCase().includes(q)) {
        return true;
      }
      return fl.steps.some((st) => {
        const srcName = elById.get(st.sourceElementId)?.name ?? "";
        const tgtName = elById.get(st.targetElementId)?.name ?? "";
        return (
          st.description.toLowerCase().includes(q) ||
          srcName.toLowerCase().includes(q) ||
          tgtName.toLowerCase().includes(q)
        );
      });
    });
  }, [model.runtimeFlows, flowQuery, elById]);

  const flowStats = useMemo(() => {
    if (!activeFlow) return { participants: 0, asyncCount: 0, branchCount: 0, parallelCount: 0 };
    const participants = new Set<string>();
    let asyncCount = 0;
    let branchCount = 0;
    let parallelCount = 0;
    for (const st of activeFlow.steps) {
      participants.add(st.sourceElementId);
      participants.add(st.targetElementId);
      if (st.stepType === "async") asyncCount++;
      if (st.stepType === "branch") branchCount++;
      if (st.stepType === "parallel") parallelCount++;
    }
    return {
      participants: participants.size,
      asyncCount,
      branchCount,
      parallelCount,
    };
  }, [activeFlow]);

  const matchingRelationships = useMemo(() => {
    const srcEl = elByKey.get(stepSource);
    const tgtEl = elByKey.get(stepTarget);
    if (!srcEl || !tgtEl) return [];
    return model.relationships.filter(
      (r) => r.sourceElementId === srcEl.id && r.targetElementId === tgtEl.id,
    );
  }, [model.relationships, elByKey, stepSource, stepTarget]);

  const relationshipOptions = useMemo(
    () => [
      { value: "", label: "Auto-match connector" },
      ...matchingRelationships.map((r) => ({
        value: r.id,
        label: [r.protocol, r.label || r.communicationMode].filter(Boolean).join(" · ") || r.id,
      })),
    ],
    [matchingRelationships],
  );

  const toStepInput = (s: RuntimeFlowStepRecord): SdFlowStepInput => ({
    stepOrder: s.stepOrder,
    stepLabel: s.stepLabel || undefined,
    stepType: s.stepType,
    sourceKeyOrId: elById.get(s.sourceElementId)?.key ?? s.sourceElementId,
    targetKeyOrId: elById.get(s.targetElementId)?.key ?? s.targetElementId,
    relationshipKeyOrId: s.relationshipId ?? null,
    description: s.description,
    conditionLabel: s.conditionLabel || undefined,
    payloadSummary: s.payloadSummary || undefined,
    failureModeNote: s.failureModeNote || undefined,
  });

  const resetStepForm = () => {
    setEditingStepId(null);
    setStepOrderText("");
    setStepLabel("");
    setStepRelationshipId("");
    setStepDesc("");
    setStepType("sequential");
    setStepCondition("");
    setStepPayload("");
    setStepFailureNote("");
  };

  const selectFlow = (flowId: string) => {
    setSelectedFlowId(flowId);
    resetStepForm();
  };

  const scrollComposerIntoView = () => {
    composerRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  };

  const beginEditStep = (st: RuntimeFlowStepRecord) => {
    setEditingStepId(st.id);
    setStepOrderText(String(st.stepOrder));
    setStepLabel(st.stepLabel ?? "");
    setStepSource(elById.get(st.sourceElementId)?.key ?? st.sourceElementId);
    setStepTarget(elById.get(st.targetElementId)?.key ?? st.targetElementId);
    setStepRelationshipId(st.relationshipId ?? "");
    setStepDesc(st.description);
    setStepType(st.stepType);
    setStepCondition(st.conditionLabel ?? "");
    setStepPayload(st.payloadSummary ?? "");
    setStepFailureNote(st.failureModeNote ?? "");
    scrollComposerIntoView();
  };

  const openCreateFlowDialog = () => {
    setFlowNameDraft("");
    setFlowDescDraft("");
    setFlowDialogMode("create");
  };

  const openEditFlowDialog = () => {
    if (!activeFlow) return;
    setFlowNameDraft(activeFlow.name);
    setFlowDescDraft(activeFlow.description ?? "");
    setFlowDialogMode("edit");
  };

  const handleSaveFlowDialog = async () => {
    if (!flowNameDraft.trim() || isReadonly) return;
    if (flowDialogMode === "create") {
      const key =
        flowNameDraft
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "_")
          .replace(/^_+|_+$/g, "")
          .slice(0, 48) || `flow_${Date.now().toString(36)}`;
      setPendingFlowKey(key);
      await onApplyOperations(
        [
          {
            op: "create_flow",
            key,
            name: flowNameDraft.trim(),
            description: flowDescDraft.trim(),
            steps: [],
          },
        ],
        { label: `Create flow ${flowNameDraft.trim()}` },
      );
      setFlowQuery("");
    } else if (flowDialogMode === "edit" && activeFlow) {
      await onApplyOperations(
        [
          {
            op: "update_flow",
            keyOrId: activeFlow.id,
            name: flowNameDraft.trim(),
            description: flowDescDraft.trim(),
          },
        ],
        { label: `Update flow ${flowNameDraft.trim()}` },
      );
    }
    setFlowDialogMode(null);
  };

  const handleDeleteActiveFlow = async () => {
    if (!activeFlow || isReadonly) return;
    const deletedId = activeFlow.id;
    await onApplyOperations([{ op: "delete_flow", keyOrId: deletedId }], {
      label: `Delete flow ${activeFlow.name}`,
      confirmDestructive: true,
    });
    setIsDeleteDialogOpen(false);
    if (selectedFlowId === deletedId) {
      setSelectedFlowId(null);
    }
    resetStepForm();
  };

  const handleSaveStep = async () => {
    if (!activeFlow || !stepSource || !stepTarget || !stepDesc.trim() || isReadonly) return;
    const parsedOrder = Number.parseInt(stepOrderText.trim(), 10);
    const validRelId =
      stepRelationshipId && matchingRelationships.some((r) => r.id === stepRelationshipId)
        ? stepRelationshipId
        : null;

    const existingInputs = activeFlow.steps.map(toStepInput);

    if (editingStepId) {
      const idx = activeFlow.steps.findIndex((s) => s.id === editingStepId);
      if (idx === -1) return;
      const updated = existingInputs.map((s, i) =>
        i === idx
          ? {
              stepOrder: Number.isFinite(parsedOrder) && parsedOrder > 0 ? parsedOrder : s.stepOrder,
              stepLabel: stepLabel.trim() || undefined,
              stepType,
              sourceKeyOrId: stepSource,
              targetKeyOrId: stepTarget,
              relationshipKeyOrId: validRelId,
              description: stepDesc.trim(),
              conditionLabel: stepCondition.trim() || undefined,
              payloadSummary: stepPayload.trim() || undefined,
              failureModeNote: stepFailureNote.trim() || undefined,
            }
          : s,
      );
      await onApplyOperations(
        [{ op: "replace_flow_steps", flowKeyOrId: activeFlow.key, steps: updated }],
        { label: `Update step in ${activeFlow.name}` },
      );
      resetStepForm();
      return;
    }

    const nextOrder =
      Number.isFinite(parsedOrder) && parsedOrder > 0
        ? parsedOrder
        : activeFlow.steps.length > 0
          ? Math.max(...activeFlow.steps.map((s) => s.stepOrder)) + 1
          : 1;

    await onApplyOperations(
      [
        {
          op: "replace_flow_steps",
          flowKeyOrId: activeFlow.key,
          steps: [
            ...existingInputs,
            {
              stepOrder: nextOrder,
              stepLabel: stepLabel.trim() || undefined,
              stepType,
              sourceKeyOrId: stepSource,
              targetKeyOrId: stepTarget,
              relationshipKeyOrId: validRelId,
              description: stepDesc.trim(),
              conditionLabel: stepCondition.trim() || undefined,
              payloadSummary: stepPayload.trim() || undefined,
              failureModeNote: stepFailureNote.trim() || undefined,
            },
          ],
        },
      ],
      { label: `Add step to ${activeFlow.name}` },
    );
    resetStepForm();
  };

  const handleMoveStep = async (index: number, delta: -1 | 1) => {
    if (!activeFlow || isReadonly) return;
    const targetIdx = index + delta;
    if (targetIdx < 0 || targetIdx >= activeFlow.steps.length) return;
    const nextSteps = [...activeFlow.steps];
    const [moved] = nextSteps.splice(index, 1);
    nextSteps.splice(targetIdx, 0, moved!);
    const reordered = nextSteps.map((s, idx) => ({
      ...toStepInput(s),
      stepOrder: idx + 1,
    }));
    await onApplyOperations(
      [{ op: "replace_flow_steps", flowKeyOrId: activeFlow.key, steps: reordered }],
      { label: `Reorder steps in ${activeFlow.name}` },
    );
  };

  const handleDeleteStep = async (stepId: string) => {
    if (!activeFlow || isReadonly) return;
    const remaining = activeFlow.steps.filter((s) => s.id !== stepId).map(toStepInput);
    await onApplyOperations(
      [{ op: "replace_flow_steps", flowKeyOrId: activeFlow.key, steps: remaining }],
      { label: `Delete step from ${activeFlow.name}` },
    );
    if (editingStepId === stepId) resetStepForm();
  };

  const editingStep = activeFlow?.steps.find((s) => s.id === editingStepId) ?? null;
  const flowSelectorOptions = useMemo(
    () =>
      model.runtimeFlows.map((fl) => ({
        value: fl.id,
        label: `${fl.name} (${fl.steps.length})`,
      })),
    [model.runtimeFlows],
  );

  const flowsSidebar = (
    <LayoutPanel
      width={300}
      hasDivider
      isScrollable={false}
      padding={0}
      label="Runtime Flows list"
    >
      <Layout
        height="fill"
        header={
          <LayoutHeader hasDivider padding={3}>
            <VStack gap={2} width="100%">
              <HStack justify="between" align="center" width="100%" gap={2}>
                <HStack gap={1.5} align="center">
                  <Heading level={4}>Runtime Flows</Heading>
                  <Badge label={model.runtimeFlows.length} variant="neutral" />
                </HStack>
                {!isReadonly && (
                  <Button
                    label="New Flow"
                    size="sm"
                    variant="secondary"
                    icon={<Icon icon={Plus} size="xsm" />}
                    onClick={openCreateFlowDialog}
                  />
                )}
              </HStack>
              {model.runtimeFlows.length > 0 && (
                <TextInput
                  type="search"
                  label="Filter runtime flows"
                  isLabelHidden
                  size="sm"
                  width="100%"
                  startIcon={<Icon icon={Search} size="xsm" />}
                  hasClear
                  value={flowQuery}
                  onChange={setFlowQuery}
                  placeholder="Filter flows or elements..."
                />
              )}
            </VStack>
          </LayoutHeader>
        }
        content={
          <LayoutContent padding={0} isScrollable label="Runtime Flows navigation">
            {model.runtimeFlows.length === 0 ? (
              <VStack padding={4}>
                <EmptyState
                  isCompact
                  icon={<Icon icon={Workflow} size="md" />}
                  title="No flows yet"
                  description="Create your first runtime flow to map an end-to-end execution sequence."
                />
              </VStack>
            ) : filteredFlows.length === 0 ? (
              <VStack padding={4}>
                <EmptyState
                  isCompact
                  title="No matching flows"
                  description={`No runtime flows match "${flowQuery.trim()}".`}
                  actions={
                    <Button
                      label="Clear filter"
                      size="sm"
                      variant="secondary"
                      onClick={() => setFlowQuery("")}
                    />
                  }
                />
              </VStack>
            ) : (
              <List density="compact" edge="padded" hasDividers>
                {filteredFlows.map((fl) => {
                  const isSelected = activeFlow?.id === fl.id;
                  return (
                    <ListItem
                      key={fl.id}
                      itemKey={fl.id}
                      isSelected={isSelected}
                      align="start"
                      label={
                        <Text
                          type="body"
                          size="sm"
                          weight={isSelected ? "semibold" : "medium"}
                          maxLines={2}
                        >
                          {fl.name}
                        </Text>
                      }
                      description={fl.description || undefined}
                      endContent={
                        <Badge
                          label={fl.steps.length}
                          variant={isSelected ? "info" : "neutral"}
                        />
                      }
                      onClick={() => selectFlow(fl.id)}
                    />
                  );
                })}
              </List>
            )}
          </LayoutContent>
        }
      />
    </LayoutPanel>
  );

  const compactFlowHeader = isCompactLayout ? (
    <LayoutHeader hasDivider padding={3}>
      <HStack justify="between" align="center" gap={2} width="100%" wrap="wrap">
        <HStack gap={2} align="center" style={{ flex: 1, minWidth: 220 }}>
          <HStack gap={1.5} align="center" style={{ flexShrink: 0 }}>
            <Heading level={4}>Flows</Heading>
            <Badge label={model.runtimeFlows.length} variant="neutral" />
          </HStack>
          {model.runtimeFlows.length > 0 && (
            <Selector
              label="Select runtime flow"
              isLabelHidden
              size="sm"
              width="100%"
              options={flowSelectorOptions}
              value={activeFlow?.id ?? ""}
              onChange={(v) => typeof v === "string" && selectFlow(v)}
            />
          )}
        </HStack>
        {!isReadonly && (
          <Button
            label="New Flow"
            size="sm"
            variant="secondary"
            icon={<Icon icon={Plus} size="xsm" />}
            onClick={openCreateFlowDialog}
          />
        )}
      </HStack>
    </LayoutHeader>
  ) : undefined;

  const activeFlowWorkbench = !activeFlow ? (
    <LayoutContent padding={6} isScrollable label="Runtime Flows Studio">
      <EmptyState
        icon={<Icon icon={Workflow} size="lg" />}
        title="No runtime flows defined"
        description="Define end-to-end execution journeys across your services, queues, and stores, then step through or animate them directly on the architecture canvas."
        actions={
          !isReadonly ? (
            <Button
              label="Create Flow"
              size="sm"
              variant="primary"
              icon={<Icon icon={Plus} size="xsm" />}
              onClick={openCreateFlowDialog}
            />
          ) : undefined
        }
      />
    </LayoutContent>
  ) : (
    <Layout
      height="fill"
      header={
        <LayoutHeader hasDivider padding={4}>
          <HStack justify="between" align="start" gap={3} wrap="wrap" width="100%">
            <VStack gap={1} style={{ flex: 1, minWidth: 240 }}>
              <HStack gap={1.5} align="center" wrap="wrap">
                <Text type="code" size="xsm" color="secondary">
                  {activeFlow.key}
                </Text>
                <Text type="supporting" size="xsm" color="secondary">
                  · {activeFlow.steps.length}{" "}
                  {activeFlow.steps.length === 1 ? "step" : "steps"}
                </Text>
                {flowStats.participants > 0 && (
                  <Text type="supporting" size="xsm" color="secondary">
                    · {flowStats.participants}{" "}
                    {flowStats.participants === 1 ? "element" : "elements"}
                  </Text>
                )}
                {flowStats.asyncCount > 0 && (
                  <Token label={`${flowStats.asyncCount} async`} size="sm" color="purple" />
                )}
                {flowStats.branchCount > 0 && (
                  <Token label={`${flowStats.branchCount} branch`} size="sm" color="orange" />
                )}
                {flowStats.parallelCount > 0 && (
                  <Token label={`${flowStats.parallelCount} parallel`} size="sm" color="teal" />
                )}
              </HStack>
              <Heading level={3}>{activeFlow.name}</Heading>
              {activeFlow.description && (
                <Text type="supporting" color="secondary">
                  {activeFlow.description}
                </Text>
              )}
            </VStack>

            <HStack gap={1.5} align="center" wrap="wrap" style={{ flexShrink: 0 }}>
              {!isReadonly && (
                <HStack gap={0.5} align="center">
                  <IconButton
                    label="Edit flow details"
                    tooltip="Edit flow details"
                    size="sm"
                    variant="ghost"
                    icon={<Icon icon={Pencil} size="xsm" />}
                    onClick={openEditFlowDialog}
                  />
                  <IconButton
                    label="Delete flow"
                    tooltip="Delete flow"
                    size="sm"
                    variant="ghost"
                    icon={<Icon icon={Trash2} size="xsm" />}
                    onClick={() => setIsDeleteDialogOpen(true)}
                  />
                </HStack>
              )}
              <Button
                label="Present on Canvas"
                size="sm"
                variant="secondary"
                icon={<Icon icon={Presentation} size="xsm" />}
                onClick={() => onOpenFlowOnCanvas(activeFlow.id, { autoPlay: false })}
              />
              <Button
                label="Play on Canvas"
                size="sm"
                variant="primary"
                isDisabled={activeFlow.steps.length === 0}
                icon={<Icon icon={Play} size="xsm" />}
                onClick={() => onOpenFlowOnCanvas(activeFlow.id, { autoPlay: true })}
              />
            </HStack>
          </HStack>
        </LayoutHeader>
      }
      content={
        <LayoutContent padding={4} isScrollable label={`Steps for ${activeFlow.name}`}>
          <VStack gap={5} width="100%">
            {/* Execution Sequence */}
            <VStack gap={2} width="100%">
              <HStack justify="between" align="center" width="100%" gap={2}>
                <HStack gap={1.5} align="center">
                  <Text type="body" size="sm" weight="semibold">
                    Execution Sequence
                  </Text>
                  <Badge label={activeFlow.steps.length} variant="neutral" />
                </HStack>
                {!isReadonly && elOptions.length >= 2 && activeFlow.steps.length > 0 && (
                  <Button
                    label="New Step"
                    size="sm"
                    variant="ghost"
                    icon={<Icon icon={Plus} size="xsm" />}
                    onClick={() => {
                      resetStepForm();
                      scrollComposerIntoView();
                    }}
                  />
                )}
              </HStack>

              <SdFlowStepList
                steps={activeFlow.steps}
                elById={elById}
                relById={relById}
                editingStepId={editingStepId}
                isReadonly={isReadonly}
                onMoveStep={(index, delta) => void handleMoveStep(index, delta)}
                onEditStep={beginEditStep}
                onDeleteStep={(id) => void handleDeleteStep(id)}
                onJumpToComposer={scrollComposerIntoView}
              />
            </VStack>

            {/* Step Authoring Composer */}
            {!isReadonly &&
              (elOptions.length >= 2 ? (
                <SdFlowStepComposer
                  composerRef={composerRef}
                  isEditing={Boolean(editingStepId)}
                  editingBadgeLabel={
                    editingStep
                      ? editingStep.stepLabel || String(editingStep.stepOrder)
                      : undefined
                  }
                  nextOrderPlaceholder={activeFlow.steps.length + 1}
                  elOptions={elOptions}
                  relationshipOptions={relationshipOptions}
                  hasMatchingRelationships={matchingRelationships.length > 0}
                  stepSource={stepSource}
                  stepTarget={stepTarget}
                  stepType={stepType}
                  stepOrderText={stepOrderText}
                  stepLabel={stepLabel}
                  stepRelationshipId={stepRelationshipId}
                  stepDesc={stepDesc}
                  stepCondition={stepCondition}
                  stepPayload={stepPayload}
                  stepFailureNote={stepFailureNote}
                  onChangeSource={(v) => {
                    setStepSource(v);
                    setStepRelationshipId("");
                  }}
                  onChangeTarget={(v) => {
                    setStepTarget(v);
                    setStepRelationshipId("");
                  }}
                  onSwapEndpoints={() => {
                    setStepSource(stepTarget);
                    setStepTarget(stepSource);
                    setStepRelationshipId("");
                  }}
                  onChangeStepType={setStepType}
                  onChangeOrderText={setStepOrderText}
                  onChangeStepLabel={setStepLabel}
                  onChangeRelationshipId={setStepRelationshipId}
                  onChangeDesc={setStepDesc}
                  onChangeCondition={setStepCondition}
                  onChangePayload={setStepPayload}
                  onChangeFailureNote={setStepFailureNote}
                  onSave={() => void handleSaveStep()}
                  onCancelEdit={resetStepForm}
                />
              ) : (
                <Banner
                  status="info"
                  title="Add at least 2 architecture elements to author steps"
                  description="Flow steps trace calls between a source element and a target element. Add elements on the Canvas or Catalog first."
                />
              ))}
          </VStack>
        </LayoutContent>
      }
    />
  );

  return (
    <>
      <Layout
        ref={rootRef}
        height="fill"
        header={compactFlowHeader}
        start={!isCompactLayout ? flowsSidebar : undefined}
        content={activeFlowWorkbench}
      />

      {/* Create / Edit Flow Dialog */}
      <Dialog
        isOpen={flowDialogMode !== null}
        onOpenChange={(open) => {
          if (!open) setFlowDialogMode(null);
        }}
        width={480}
        padding={5}
        purpose="form"
      >
        <Layout
          defaultHasDividers
          header={
            <DialogHeader
              title={flowDialogMode === "create" ? "New Runtime Flow" : "Edit Runtime Flow"}
              subtitle={
                flowDialogMode === "create"
                  ? "Define an end-to-end execution journey across your system components."
                  : "Update the flow's title and narrative summary."
              }
              onOpenChange={(open) => {
                if (!open) setFlowDialogMode(null);
              }}
            />
          }
          content={
            <LayoutContent padding={0}>
              <VStack gap={3} paddingBlock={3} width="100%">
                <TextInput
                  label="Flow Name"
                  width="100%"
                  isRequired
                  hasAutoFocus
                  value={flowNameDraft}
                  onChange={setFlowNameDraft}
                  onEnter={() => void handleSaveFlowDialog()}
                  placeholder="e.g., Checkout & Payment Authorization"
                />
                <TextArea
                  label="Description"
                  width="100%"
                  isOptional
                  value={flowDescDraft}
                  onChange={setFlowDescDraft}
                  placeholder="Trigger, participating services, and expected outcome"
                />
              </VStack>
            </LayoutContent>
          }
          footer={
            <LayoutFooter padding={0}>
              <HStack justify="end" gap={2} paddingBlockStart={3} width="100%">
                <Button label="Cancel" variant="ghost" onClick={() => setFlowDialogMode(null)} />
                <Button
                  label={flowDialogMode === "create" ? "Create Flow" : "Save Changes"}
                  variant="primary"
                  isDisabled={!flowNameDraft.trim()}
                  onClick={() => void handleSaveFlowDialog()}
                />
              </HStack>
            </LayoutFooter>
          }
        />
      </Dialog>

      {/* Delete Flow Confirmation Dialog */}
      <Dialog
        isOpen={isDeleteDialogOpen && Boolean(activeFlow)}
        onOpenChange={setIsDeleteDialogOpen}
        width={420}
        padding={5}
      >
        <Layout
          defaultHasDividers
          header={
            <DialogHeader
              title="Delete runtime flow?"
              subtitle={
                activeFlow
                  ? `This removes "${activeFlow.name}" and its ${activeFlow.steps.length} ${activeFlow.steps.length === 1 ? "step" : "steps"}.`
                  : undefined
              }
              onOpenChange={setIsDeleteDialogOpen}
            />
          }
          content={
            <LayoutContent padding={0}>
              <VStack paddingBlock={3}>
                <Text type="supporting" color="secondary">
                  Architecture elements and connectors are kept intact; you can undo this change
                  from the top toolbar.
                </Text>
              </VStack>
            </LayoutContent>
          }
          footer={
            <LayoutFooter padding={0}>
              <HStack justify="end" gap={2} paddingBlockStart={3} width="100%">
                <Button
                  label="Cancel"
                  variant="ghost"
                  onClick={() => setIsDeleteDialogOpen(false)}
                />
                <Button
                  label="Delete Flow"
                  variant="destructive"
                  onClick={() => void handleDeleteActiveFlow()}
                />
              </HStack>
            </LayoutFooter>
          }
        />
      </Dialog>
    </>
  );
}
