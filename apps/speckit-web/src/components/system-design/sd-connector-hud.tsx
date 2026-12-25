import { Badge } from "@astryxdesign/core/Badge";
import { Card } from "@astryxdesign/core/Card";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { Text } from "@astryxdesign/core/Text";
import { Token } from "@astryxdesign/core/Token";
import { VStack } from "@astryxdesign/core/VStack";
import type {
  ArchitectureElementRecord,
  ArchitectureRelationshipRecord,
  RuntimeFlowRecord,
} from "@speckit-studio/client/browser";
import { ArrowRight, ShieldAlert } from "lucide-react";
import { memo } from "react";
import { useSdCanvasStore } from "./canvas-store/sd-canvas-provider";
import { SdScenarioExplainerHud } from "./sd-scenario-explainer-hud";

export interface SdConnectorHudProps {
  visibleRelationships: readonly ArchitectureRelationshipRecord[];
  elMap: ReadonlyMap<string, ArchitectureElementRecord>;
  runtimeFlows?: readonly RuntimeFlowRecord[];
  isReadonly?: boolean;
  onOpenFlowsStudio?: () => void;
  onShowFullScenario?: (flowId: string, beatIndex: number | null) => void;
}

/**
 * Unified floating bottom detail overlay.
 * - When Scenario Presentation is active: displays `SdScenarioExplainerHud` (live presenter deck),
 *   temporarily peeking at an unrelated hovered connector when paused and restoring the step on leave.
 * - When idle: renders focused connector details strictly on `hoveredEdgeId ?? selectedEdgeId`.
 */
export const SdConnectorHud = memo(function SdConnectorHud({
  visibleRelationships,
  elMap,
  runtimeFlows = [],
  isReadonly = false,
  onOpenFlowsStudio,
  onShowFullScenario,
}: SdConnectorHudProps) {
  const hoveredEdgeId = useSdCanvasStore((s) => s.hoveredEdgeId);
  const selectedEdgeId = useSdCanvasStore((s) => s.selectedEdgeId);
  const presentedFlowId = useSdCanvasStore((s) => s.presentedFlowId);
  const isScenarioPlaying = useSdCanvasStore((s) => s.isScenarioPlaying);
  const activeBeatIndex = useSdCanvasStore((s) => s.activeBeatIndex);
  const activeBeatTotal = useSdCanvasStore((s) => s.scenarioHighlight.beats.length);
  const isHoveredEdgeInActiveBeat = useSdCanvasStore((s) =>
    Boolean(s.hoveredEdgeId && s.scenarioHighlight.activeRelationshipIds.has(s.hoveredEdgeId)),
  );

  const presentedFlow = presentedFlowId
    ? (runtimeFlows.find((f) => f.id === presentedFlowId) ?? null)
    : null;

  // When presenting and NOT peeking at an unrelated hovered connector while paused, render Scenario Explainer
  const isHoverPeekingDuringPause = Boolean(
    presentedFlow && !isScenarioPlaying && hoveredEdgeId && !isHoveredEdgeInActiveBeat,
  );

  if (presentedFlow && !isHoverPeekingDuringPause) {
    return (
      <SdScenarioExplainerHud
        flow={presentedFlow}
        visibleRelationships={visibleRelationships}
        elMap={elMap}
        isReadonly={isReadonly}
        onOpenFlowsStudio={onOpenFlowsStudio}
        onShowFullScenario={onShowFullScenario}
      />
    );
  }

  const activeHudEdgeId = hoveredEdgeId ?? selectedEdgeId;
  if (!activeHudEdgeId) return null;

  const activeRel = visibleRelationships.find((r) => r.id === activeHudEdgeId);
  if (!activeRel) return null;

  const srcEl = elMap.get(activeRel.sourceElementId);
  const tgtEl = elMap.get(activeRel.targetElementId);
  const crossesTb = Boolean(
    srcEl &&
      tgtEl &&
      srcEl.trustBoundaryId !== tgtEl.trustBoundaryId &&
      (srcEl.trustBoundaryId || tgtEl.trustBoundaryId),
  );
  const metaParts = [
    activeRel.authMechanism && `Auth: ${activeRel.authMechanism}`,
    activeRel.encryptionNote && activeRel.encryptionNote,
    activeRel.dataClassification && `Data: ${activeRel.dataClassification}`,
    activeRel.latencyBudgetMs ? `SLA: ${activeRel.latencyBudgetMs}ms` : null,
    activeRel.throughputNote && activeRel.throughputNote,
  ].filter(Boolean);

  return (
    <Card
      padding={3}
      elevation="med"
      role="status"
      aria-label="Focused connector details"
      style={{
        position: "absolute",
        bottom: 16,
        left: "50%",
        transform: "translateX(-50%)",
        zIndex: 55,
        maxWidth: "min(680px, calc(100% - 140px))",
        width: "max-content",
        background: "var(--color-background-surface)",
        border: "1px solid var(--color-border-emphasized)",
        boxShadow: "var(--shadow-med)",
        pointerEvents: selectedEdgeId ? "auto" : "none",
      }}
    >
      <VStack gap={1.5}>
        {isHoverPeekingDuringPause && presentedFlow && (
          <Text type="supporting" size="2xs" color="secondary">
            Paused on {presentedFlow.name}
            {activeBeatIndex !== null && activeBeatTotal > 0
              ? ` (Step ${activeBeatIndex + 1}/${activeBeatTotal})`
              : ""}{" "}
            — move away to return to explainer
          </Text>
        )}
        <HStack gap={2} align="center" justify="between" wrap="wrap">
          <HStack gap={1.5} align="center" wrap="wrap">
            <Text type="body" size="sm" weight="semibold">
              {srcEl?.name ?? activeRel.sourceElementId}
            </Text>
            <Icon icon={ArrowRight} size="xsm" style={{ color: "var(--color-text-secondary)" }} />
            <Text type="body" size="sm" weight="semibold">
              {tgtEl?.name ?? activeRel.targetElementId}
            </Text>
            {activeRel.protocol && <Token label={activeRel.protocol} size="sm" color="blue" />}
            {activeRel.communicationMode !== "sync" && (
              <Token label={activeRel.communicationMode} size="sm" color="default" />
            )}
            {crossesTb && <Badge label="Crosses trust boundary" variant="error" />}
          </HStack>
        </HStack>
        {activeRel.label && (
          <Text type="supporting" size="sm" color="primary">
            {activeRel.label}
          </Text>
        )}
        {metaParts.length > 0 && (
          <HStack gap={2} align="center" wrap="wrap">
            {crossesTb && <Icon icon={ShieldAlert} size="xsm" style={{ color: "var(--color-danger)" }} />}
            <Text type="supporting" size="2xs" color="inherit" style={{ color: "var(--color-text-gray)" }}>
              {metaParts.join(" · ")}
            </Text>
          </HStack>
        )}
      </VStack>
    </Card>
  );
});
