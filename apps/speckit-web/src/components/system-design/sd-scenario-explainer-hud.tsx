import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Text } from "@astryxdesign/core/Text";
import { Token } from "@astryxdesign/core/Token";
import { VStack } from "@astryxdesign/core/VStack";
import type {
  ArchitectureElementRecord,
  ArchitectureRelationshipRecord,
  FlowStepType,
  RuntimeFlowRecord,
} from "@speckit-studio/client/browser";
import {
  AlertTriangle,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Eye,
  GitBranch,
  LocateFixed,
  Pause,
  Play,
  Repeat,
  RotateCcw,
  ShieldAlert,
  X,
} from "lucide-react";
import { memo, useMemo } from "react";
import { useSdCanvasActions, useSdCanvasStore } from "./canvas-store/sd-canvas-provider";
import {
  SD_PLAYBACK_SPEED_LABEL,
  type SdPlaybackSpeed,
  type SdResolvedScenarioStep,
} from "./sd-scenario-presentation";

export interface SdScenarioExplainerHudProps {
  flow: RuntimeFlowRecord;
  visibleRelationships: readonly ArchitectureRelationshipRecord[];
  elMap: ReadonlyMap<string, ArchitectureElementRecord>;
  isReadonly: boolean;
  onOpenFlowsStudio?: () => void;
  onShowFullScenario?: (flowId: string, beatIndex: number | null) => void;
}

const SPEED_ORDER: readonly SdPlaybackSpeed[] = ["slow", "normal", "fast"];

const STEP_TYPE_LABEL: Record<FlowStepType, string> = {
  sequential: "Sequential",
  async: "Async",
  branch: "Branch",
  parallel: "Parallel",
};

function nextSpeed(current: SdPlaybackSpeed): SdPlaybackSpeed {
  const idx = SPEED_ORDER.indexOf(current);
  return SPEED_ORDER[(idx + 1) % SPEED_ORDER.length]!;
}

/**
 * Floating bottom Scenario Explainer Deck.
 * Occupies the bottom detail slot during Scenario Presentation: displays live narration
 * (step description, parallel branches, conditions, payloads, failure notes, connector SLA/security)
 * alongside integrated Play/Pause/Step/Replay/Speed/Loop/Auto-Follow controls.
 */
export const SdScenarioExplainerHud = memo(function SdScenarioExplainerHud({
  flow,
  visibleRelationships,
  elMap,
  isReadonly,
  onOpenFlowsStudio,
  onShowFullScenario,
}: SdScenarioExplainerHudProps) {
  const actions = useSdCanvasActions();
  const scenarioHighlight = useSdCanvasStore((s) => s.scenarioHighlight);
  const activeBeatIndex = useSdCanvasStore((s) => s.activeBeatIndex);
  const isPlaying = useSdCanvasStore((s) => s.isScenarioPlaying);
  const isCompleted = useSdCanvasStore((s) => s.isScenarioCompleted);
  const playbackSpeed = useSdCanvasStore((s) => s.playbackSpeed);
  const isLooping = useSdCanvasStore((s) => s.isScenarioLooping);
  const isAutoFollowCamera = useSdCanvasStore((s) => s.isAutoFollowCamera);
  const isCameraFollowYielded = useSdCanvasStore((s) => s.isCameraFollowYielded);

  const relById = useMemo(() => {
    const map = new Map<string, ArchitectureRelationshipRecord>();
    for (const r of visibleRelationships) map.set(r.id, r);
    return map;
  }, [visibleRelationships]);

  const beats = scenarioHighlight.beats;
  const totalBeats = beats.length;
  const activeBeat = scenarioHighlight.activeBeat;
  const hasOffViewElements = scenarioHighlight.offViewElementIds.size > 0;

  const renderStepRow = (rs: SdResolvedScenarioStep, compact: boolean) => {
    const { step } = rs;
    const srcEl = elMap.get(step.sourceElementId);
    const tgtEl = elMap.get(step.targetElementId);
    const matchedRel = rs.matchedRelationshipId ? (relById.get(rs.matchedRelationshipId) ?? null) : null;
    const crossesTb = Boolean(
      srcEl &&
        tgtEl &&
        srcEl.trustBoundaryId !== tgtEl.trustBoundaryId &&
        (srcEl.trustBoundaryId || tgtEl.trustBoundaryId),
    );

    const relMetaParts = matchedRel
      ? [
          matchedRel.authMechanism && `Auth: ${matchedRel.authMechanism}`,
          matchedRel.encryptionNote && matchedRel.encryptionNote,
          matchedRel.dataClassification && `Data: ${matchedRel.dataClassification}`,
          matchedRel.latencyBudgetMs ? `SLA: ${matchedRel.latencyBudgetMs}ms` : null,
          matchedRel.throughputNote && matchedRel.throughputNote,
        ].filter(Boolean)
      : [];

    const missingNames = rs.missingElementIds.map((id) => elMap.get(id)?.name ?? id);

    return (
      <VStack
        key={step.id}
        gap={1}
        width="100%"
        style={
          compact
            ? {
                paddingTop: 6,
                borderTop: "1px solid var(--color-border)",
              }
            : undefined
        }
      >
        <HStack gap={1.5} align="center" wrap="wrap">
          <Token label={`#${rs.displayNumber}`} size="sm" color="blue" />
          <Text type="body" size="sm" weight="semibold">
            {srcEl?.name ?? step.sourceElementId}
          </Text>
          <Icon icon={ArrowRight} size="xsm" style={{ color: "var(--color-text-secondary)" }} />
          <Text type="body" size="sm" weight="semibold">
            {tgtEl?.name ?? step.targetElementId}
          </Text>
          <Token
            label={STEP_TYPE_LABEL[step.stepType] ?? step.stepType}
            size="sm"
            color={step.stepType === "branch" ? "orange" : step.stepType === "parallel" ? "purple" : "default"}
          />
          {step.conditionLabel && <Badge label={`If: ${step.conditionLabel}`} variant="warning" />}
          {matchedRel?.protocol && <Token label={matchedRel.protocol} size="sm" color="blue" />}
          {matchedRel && matchedRel.communicationMode !== "sync" && (
            <Token label={matchedRel.communicationMode} size="sm" color="default" />
          )}
          {crossesTb && <Badge label="Crosses trust boundary" variant="error" />}
        </HStack>

        {step.description && (
          <Text type="supporting" size="sm" color="primary">
            {step.description}
          </Text>
        )}

        {(step.payloadSummary || step.failureModeNote || relMetaParts.length > 0) && (
          <VStack gap={0.5} width="100%">
            {step.payloadSummary && (
              <Text type="supporting" size="2xs" color="inherit" style={{ color: "var(--color-text-gray)" }}>
                Payload: {step.payloadSummary}
              </Text>
            )}
            {step.failureModeNote && (
              <HStack gap={1} align="center" wrap="wrap">
                <Icon icon={AlertTriangle} size="xsm" style={{ color: "var(--color-warning, var(--color-data-categorical-orange))" }} />
                <Text type="supporting" size="2xs" color="inherit" style={{ color: "var(--color-text-gray)" }}>
                  Failure / fallback: {step.failureModeNote}
                </Text>
              </HStack>
            )}
            {relMetaParts.length > 0 && (
              <HStack gap={1.5} align="center" wrap="wrap">
                {crossesTb && <Icon icon={ShieldAlert} size="xsm" style={{ color: "var(--color-danger)" }} />}
                <Text type="supporting" size="2xs" color="inherit" style={{ color: "var(--color-text-gray)" }}>
                  {relMetaParts.join(" · ")}
                </Text>
              </HStack>
            )}
          </VStack>
        )}

        {missingNames.length > 0 && (
          <HStack gap={1.5} align="center" wrap="wrap">
            <Icon icon={Eye} size="xsm" style={{ color: "var(--color-text-secondary)" }} />
            <Text type="supporting" size="2xs" color="secondary">
              Outside current view: {missingNames.join(", ")}
            </Text>
            {onShowFullScenario && (
              <Button
                label="Show full scenario"
                size="sm"
                variant="secondary"
                onClick={() => onShowFullScenario(flow.id, activeBeatIndex)}
              />
            )}
          </HStack>
        )}

        {missingNames.length === 0 && !rs.matchedRelationshipId && (
          <Text type="supporting" size="2xs" color="secondary">
            Implicit step — no drawn connector between these elements
          </Text>
        )}
      </VStack>
    );
  };

  const playButtonLabel = isPlaying ? "Pause scenario" : isCompleted ? "Replay scenario" : "Play scenario";
  const playButtonText = isPlaying ? "Pause" : isCompleted ? "Replay" : "Play";

  return (
    <Card
      padding={3}
      elevation="med"
      role="region"
      aria-label="Scenario presentation explainer"
      style={{
        position: "absolute",
        bottom: 16,
        left: "50%",
        transform: "translateX(-50%)",
        zIndex: 55,
        width: "min(760px, calc(100% - 140px))",
        maxHeight: "38vh",
        overflowY: "auto",
        background: "var(--color-background-surface)",
        border: "1px solid var(--color-border-emphasized)",
        boxShadow: "var(--shadow-med)",
        pointerEvents: "auto",
      }}
    >
      <VStack gap={2} width="100%">
        {/* Control & header bar */}
        <HStack justify="between" align="center" gap={2} width="100%" wrap="wrap">
          <HStack gap={1.5} align="center" wrap="wrap">
            <Token label={flow.name} size="sm" color="blue" />
            {totalBeats > 0 && (
              <Text type="supporting" size="2xs" weight="semibold" color="secondary">
                {activeBeat !== null && activeBeatIndex !== null
                  ? `Step ${activeBeatIndex + 1} of ${totalBeats}`
                  : `Overview · ${totalBeats} ${totalBeats === 1 ? "step" : "steps"}`}
              </Text>
            )}
            {activeBeat?.isParallel && (
              <HStack gap={0.5} align="center">
                <Icon icon={GitBranch} size="xsm" style={{ color: "var(--color-data-categorical-purple)" }} />
                <Token label={`Parallel (${activeBeat.steps.length})`} size="sm" color="purple" />
              </HStack>
            )}
            {isCompleted && <Badge label="Completed" variant="info" />}
          </HStack>

          <HStack gap={1} align="center" wrap="wrap">
            {totalBeats > 0 && (
              <>
                <IconButton
                  label="Previous step"
                  tooltip="Previous step (←)"
                  size="sm"
                  variant="ghost"
                  icon={<Icon icon={ChevronLeft} size="sm" />}
                  onClick={() => actions.stepScenarioBeat(-1)}
                />
                <Button
                  label={playButtonText}
                  aria-label={playButtonLabel}
                  size="sm"
                  variant="primary"
                  icon={<Icon icon={isPlaying ? Pause : isCompleted ? RotateCcw : Play} size="xsm" />}
                  onClick={() => (isCompleted ? actions.restartScenario({ autoPlay: true }) : actions.toggleScenarioPlayback())}
                />
                <IconButton
                  label="Next step"
                  tooltip="Next step (→)"
                  size="sm"
                  variant="ghost"
                  icon={<Icon icon={ChevronRight} size="sm" />}
                  onClick={() => actions.stepScenarioBeat(1)}
                />
                <IconButton
                  label="Restart scenario"
                  tooltip="Restart from Step 1 (R)"
                  size="sm"
                  variant="ghost"
                  icon={<Icon icon={RotateCcw} size="xsm" />}
                  onClick={() => actions.restartScenario({ autoPlay: true })}
                />
                <Button
                  label={SD_PLAYBACK_SPEED_LABEL[playbackSpeed]}
                  aria-label={`Playback speed ${SD_PLAYBACK_SPEED_LABEL[playbackSpeed]}`}
                  size="sm"
                  variant="ghost"
                  onClick={() => actions.setPlaybackSpeed(nextSpeed(playbackSpeed))}
                />
                <IconButton
                  label={isLooping ? "Disable loop playback" : "Enable loop playback"}
                  tooltip={isLooping ? "Loop: On" : "Loop: Off"}
                  size="sm"
                  variant={isLooping ? "primary" : "ghost"}
                  icon={<Icon icon={Repeat} size="xsm" />}
                  onClick={() => actions.toggleScenarioLooping()}
                />
                <IconButton
                  label={
                    isCameraFollowYielded
                      ? "Re-center on active step"
                      : isAutoFollowCamera
                        ? "Disable auto-follow camera"
                        : "Enable auto-follow camera"
                  }
                  tooltip={
                    isCameraFollowYielded
                      ? "Re-center camera on active step"
                      : isAutoFollowCamera
                        ? "Auto-follow camera: On"
                        : "Auto-follow camera: Off"
                  }
                  size="sm"
                  variant={isAutoFollowCamera && !isCameraFollowYielded ? "primary" : "ghost"}
                  icon={<Icon icon={LocateFixed} size="xsm" />}
                  onClick={() =>
                    isCameraFollowYielded ? actions.recenterScenarioCamera() : actions.toggleAutoFollowCamera()
                  }
                />
              </>
            )}
            <IconButton
              label="Exit scenario presentation"
              tooltip="Exit presentation (Esc)"
              size="sm"
              variant="ghost"
              icon={<Icon icon={X} size="xsm" />}
              onClick={() => actions.exitScenarioPresentation()}
            />
          </HStack>
        </HStack>

        {/* Interactive beat timeline strip */}
        {totalBeats > 0 && (
          <div className="sk-sd-explainer-progress" role="group" aria-label="Scenario step timeline">
            {beats.map((beat) => {
              const isBeatActive = activeBeatIndex === beat.beatIndex;
              const isBeatCompleted = activeBeatIndex !== null && beat.beatIndex < activeBeatIndex;
              const cls = [
                "sk-sd-explainer-beat-btn",
                isBeatActive
                  ? "sk-sd-explainer-beat-btn--active"
                  : isBeatCompleted
                    ? "sk-sd-explainer-beat-btn--completed"
                    : "",
              ]
                .filter(Boolean)
                .join(" ");
              const summary = beat.steps.map((s) => s.step.description).filter(Boolean).join(" / ");
              return (
                <button
                  key={beat.beatIndex}
                  type="button"
                  className={cls}
                  aria-label={`Jump to step ${beat.beatIndex + 1} (#${beat.displayLabel})${summary ? `: ${summary}` : ""}`}
                  aria-current={isBeatActive ? "step" : undefined}
                  title={`#${beat.displayLabel}${summary ? ` — ${summary}` : ""}`}
                  onClick={() => actions.jumpToScenarioBeat(beat.beatIndex)}
                />
              );
            })}
          </div>
        )}

        {/* Narrative body */}
        {totalBeats === 0 ? (
          <HStack justify="between" align="center" gap={2} width="100%" wrap="wrap">
            <Text type="supporting" size="sm" color="secondary">
              This scenario has no steps yet. Add ordered steps in the Flows studio to run a live walkthrough.
            </Text>
            {!isReadonly && onOpenFlowsStudio && (
              <Button label="Open Flows Studio" size="sm" variant="secondary" onClick={onOpenFlowsStudio} />
            )}
          </HStack>
        ) : activeBeat === null ? (
          <VStack gap={1} width="100%">
            {flow.description ? (
              <Text type="supporting" size="sm" color="primary">
                {flow.description}
              </Text>
            ) : (
              <Text type="supporting" size="sm" color="secondary">
                Click Play to watch all {totalBeats} {totalBeats === 1 ? "step" : "steps"} run across the diagram.
              </Text>
            )}
            {hasOffViewElements && onShowFullScenario && (
              <HStack gap={1.5} align="center" wrap="wrap">
                <Text type="supporting" size="2xs" color="secondary">
                  {scenarioHighlight.offViewElementIds.size}{" "}
                  {scenarioHighlight.offViewElementIds.size === 1 ? "element is" : "elements are"} outside the current view.
                </Text>
                <Button
                  label="Show full scenario"
                  size="sm"
                  variant="secondary"
                  onClick={() => onShowFullScenario(flow.id, null)}
                />
              </HStack>
            )}
          </VStack>
        ) : (
          <VStack gap={1.5} width="100%">
            {activeBeat.steps.map((rs, idx) => renderStepRow(rs, idx > 0))}
          </VStack>
        )}
      </VStack>
    </Card>
  );
});
