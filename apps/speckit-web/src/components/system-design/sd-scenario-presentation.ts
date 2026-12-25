import type {
  ArchitectureRelationshipRecord,
  RuntimeFlowRecord,
  RuntimeFlowStepRecord,
} from "@speckit-studio/client/browser";

export type SdPlaybackSpeed = "slow" | "normal" | "fast";

export const SD_PLAYBACK_SPEED_MS: Record<SdPlaybackSpeed, number> = {
  slow: 4500,
  normal: 2800,
  fast: 1500,
};

export const SD_PLAYBACK_SPEED_LABEL: Record<SdPlaybackSpeed, string> = {
  slow: "0.5x",
  normal: "1x",
  fast: "2x",
};

export type SdScenarioVisualRole = "none" | "active" | "completed" | "overview" | "dimmed";

export interface SdResolvedScenarioStep {
  step: RuntimeFlowStepRecord;
  displayNumber: string;
  matchedRelationshipId: string | null;
  isSourceVisible: boolean;
  isTargetVisible: boolean;
  missingElementIds: readonly string[];
}

export interface SdScenarioBeat {
  beatIndex: number;
  stepOrder: number;
  displayLabel: string;
  isParallel: boolean;
  steps: readonly SdResolvedScenarioStep[];
  elementIds: readonly string[];
  visibleElementIds: readonly string[];
  relationshipIds: readonly string[];
}

export interface SdScenarioHighlightState {
  flowId: string | null;
  beats: readonly SdScenarioBeat[];
  activeBeatIndex: number | null;
  activeBeat: SdScenarioBeat | null;
  activeElementIds: ReadonlySet<string>;
  activeRelationshipIds: ReadonlySet<string>;
  completedElementIds: ReadonlySet<string>;
  completedRelationshipIds: ReadonlySet<string>;
  participatingElementIds: ReadonlySet<string>;
  participatingRelationshipIds: ReadonlySet<string>;
  stepBadgesByRelationshipId: ReadonlyMap<string, string[]>;
  offViewElementIds: ReadonlySet<string>;
}

const EMPTY_STRING_SET: ReadonlySet<string> = new Set<string>();
const EMPTY_BADGE_MAP: ReadonlyMap<string, string[]> = new Map<string, string[]>();

export const EMPTY_SCENARIO_HIGHLIGHT: SdScenarioHighlightState = {
  flowId: null,
  beats: [],
  activeBeatIndex: null,
  activeBeat: null,
  activeElementIds: EMPTY_STRING_SET,
  activeRelationshipIds: EMPTY_STRING_SET,
  completedElementIds: EMPTY_STRING_SET,
  completedRelationshipIds: EMPTY_STRING_SET,
  participatingElementIds: EMPTY_STRING_SET,
  participatingRelationshipIds: EMPTY_STRING_SET,
  stepBadgesByRelationshipId: EMPTY_BADGE_MAP,
  offViewElementIds: EMPTY_STRING_SET,
};

/**
 * Resolves a scenario step to its exact visible connector ID:
 * prioritizes `step.relationshipId` when present in `visibleRelationships`,
 * falling back to the first visible connector matching `(sourceElementId, targetElementId)`.
 */
export function matchStepRelationshipId(
  step: RuntimeFlowStepRecord,
  visibleRelationships: readonly ArchitectureRelationshipRecord[],
  relById?: ReadonlyMap<string, ArchitectureRelationshipRecord>,
): string | null {
  if (step.relationshipId) {
    if (relById ? relById.has(step.relationshipId) : visibleRelationships.some((r) => r.id === step.relationshipId)) {
      return step.relationshipId;
    }
  }
  const byPair = visibleRelationships.find(
    (r) => r.sourceElementId === step.sourceElementId && r.targetElementId === step.targetElementId,
  );
  return byPair?.id ?? null;
}

/**
 * Groups ordered runtime flow steps into executable playback beats.
 * Steps sharing the same `stepOrder` (e.g. parallel fan-outs `2a`, `2b`) execute concurrently in one beat.
 */
export function buildScenarioBeats(
  flow: RuntimeFlowRecord | null,
  visibleRelationships: readonly ArchitectureRelationshipRecord[],
  visibleElementIds: ReadonlySet<string>,
): SdScenarioBeat[] {
  if (!flow || flow.steps.length === 0) return [];

  const relById = new Map<string, ArchitectureRelationshipRecord>();
  for (const r of visibleRelationships) relById.set(r.id, r);

  // Preserve original relative order as tie-breaker when stepOrder matches
  const indexed = flow.steps.map((step, idx) => ({ step, idx }));
  indexed.sort((a, b) => (a.step.stepOrder !== b.step.stepOrder ? a.step.stepOrder - b.step.stepOrder : a.idx - b.idx));

  const groups: RuntimeFlowStepRecord[][] = [];
  for (const { step } of indexed) {
    const lastGroup = groups[groups.length - 1];
    if (lastGroup && lastGroup[0]!.stepOrder === step.stepOrder) {
      lastGroup.push(step);
    } else {
      groups.push([step]);
    }
  }

  return groups.map((groupSteps, beatIndex) => {
    const resolvedSteps: SdResolvedScenarioStep[] = groupSteps.map((step) => {
      const displayNumber = step.stepLabel?.trim() || String(step.stepOrder);
      const matchedRelationshipId = matchStepRelationshipId(step, visibleRelationships, relById);
      const isSourceVisible = visibleElementIds.has(step.sourceElementId);
      const isTargetVisible = visibleElementIds.has(step.targetElementId);
      const missingElementIds: string[] = [];
      if (!isSourceVisible) missingElementIds.push(step.sourceElementId);
      if (!isTargetVisible && step.targetElementId !== step.sourceElementId) {
        missingElementIds.push(step.targetElementId);
      }
      return {
        step,
        displayNumber,
        matchedRelationshipId,
        isSourceVisible,
        isTargetVisible,
        missingElementIds,
      };
    });

    const elementIdSet = new Set<string>();
    const visibleElementIdSet = new Set<string>();
    const relationshipIdSet = new Set<string>();
    for (const rs of resolvedSteps) {
      elementIdSet.add(rs.step.sourceElementId);
      elementIdSet.add(rs.step.targetElementId);
      if (rs.isSourceVisible) visibleElementIdSet.add(rs.step.sourceElementId);
      if (rs.isTargetVisible) visibleElementIdSet.add(rs.step.targetElementId);
      if (rs.matchedRelationshipId) relationshipIdSet.add(rs.matchedRelationshipId);
    }

    const displayLabel =
      resolvedSteps.length === 1
        ? resolvedSteps[0]!.displayNumber
        : resolvedSteps.map((rs) => rs.displayNumber).join(" · ");
    const isParallel = resolvedSteps.length > 1 || resolvedSteps[0]!.step.stepType === "parallel";

    return {
      beatIndex,
      stepOrder: groupSteps[0]!.stepOrder,
      displayLabel,
      isParallel,
      steps: resolvedSteps,
      elementIds: [...elementIdSet],
      visibleElementIds: [...visibleElementIdSet],
      relationshipIds: [...relationshipIdSet],
    };
  });
}

function areBadgeMapsEqual(
  a: ReadonlyMap<string, string[]>,
  b: ReadonlyMap<string, string[]>,
): boolean {
  if (a === b) return true;
  if (a.size !== b.size) return false;
  for (const [k, listA] of a) {
    const listB = b.get(k);
    if (!listB || listA.length !== listB.length) return false;
    for (let i = 0; i < listA.length; i++) {
      if (listA[i] !== listB[i]) return false;
    }
  }
  return true;
}

/**
 * Computes full 3-state scenario highlight sets (active, completed trail, overview, dimmed)
 * and exact per-relationship step badges for the currently presented scenario and beat.
 */
export function resolveScenarioHighlight(
  flow: RuntimeFlowRecord | null,
  activeBeatIndex: number | null,
  visibleRelationships: readonly ArchitectureRelationshipRecord[],
  visibleElementIds: ReadonlySet<string>,
  prev?: SdScenarioHighlightState,
): SdScenarioHighlightState {
  if (!flow) return EMPTY_SCENARIO_HIGHLIGHT;

  const beats = buildScenarioBeats(flow, visibleRelationships, visibleElementIds);
  const participatingElementIds = new Set<string>();
  const participatingRelationshipIds = new Set<string>();
  const nextStepBadgesByRelationshipId = new Map<string, string[]>();
  const offViewElementIds = new Set<string>();

  for (const beat of beats) {
    for (const elId of beat.elementIds) {
      participatingElementIds.add(elId);
      if (!visibleElementIds.has(elId)) offViewElementIds.add(elId);
    }
    for (const rs of beat.steps) {
      if (rs.matchedRelationshipId) {
        participatingRelationshipIds.add(rs.matchedRelationshipId);
        const list = nextStepBadgesByRelationshipId.get(rs.matchedRelationshipId) ?? [];
        if (!list.includes(rs.displayNumber)) {
          list.push(rs.displayNumber);
        }
        nextStepBadgesByRelationshipId.set(rs.matchedRelationshipId, list);
      }
    }
  }

  const stepBadgesByRelationshipId =
    prev && areBadgeMapsEqual(prev.stepBadgesByRelationshipId, nextStepBadgesByRelationshipId)
      ? prev.stepBadgesByRelationshipId
      : nextStepBadgesByRelationshipId;

  const clampedIndex =
    activeBeatIndex !== null && beats.length > 0
      ? Math.max(0, Math.min(activeBeatIndex, beats.length - 1))
      : null;

  if (clampedIndex === null) {
    return {
      flowId: flow.id,
      beats,
      activeBeatIndex: null,
      activeBeat: null,
      activeElementIds: EMPTY_STRING_SET,
      activeRelationshipIds: EMPTY_STRING_SET,
      completedElementIds: EMPTY_STRING_SET,
      completedRelationshipIds: EMPTY_STRING_SET,
      participatingElementIds,
      participatingRelationshipIds,
      stepBadgesByRelationshipId,
      offViewElementIds,
    };
  }

  const activeBeat = beats[clampedIndex]!;
  const activeElementIds = new Set<string>(activeBeat.elementIds);
  const activeRelationshipIds = new Set<string>(activeBeat.relationshipIds);
  const completedElementIds = new Set<string>();
  const completedRelationshipIds = new Set<string>();

  for (let i = 0; i < clampedIndex; i++) {
    const prior = beats[i]!;
    for (const elId of prior.elementIds) {
      if (!activeElementIds.has(elId)) completedElementIds.add(elId);
    }
    for (const relId of prior.relationshipIds) {
      if (!activeRelationshipIds.has(relId)) completedRelationshipIds.add(relId);
    }
  }

  return {
    flowId: flow.id,
    beats,
    activeBeatIndex: clampedIndex,
    activeBeat,
    activeElementIds,
    activeRelationshipIds,
    completedElementIds,
    completedRelationshipIds,
    participatingElementIds,
    participatingRelationshipIds,
    stepBadgesByRelationshipId,
    offViewElementIds,
  };
}

/** Narrow primitive selector for `SdElementNode` (zero object allocations per render). */
export function resolveElementScenarioRole(
  highlight: SdScenarioHighlightState,
  elementId: string,
): SdScenarioVisualRole {
  if (!highlight.flowId || highlight.beats.length === 0) return "none";
  if (highlight.activeBeatIndex === null) {
    return highlight.participatingElementIds.has(elementId) ? "overview" : "dimmed";
  }
  if (highlight.activeElementIds.has(elementId)) return "active";
  if (highlight.completedElementIds.has(elementId)) return "completed";
  return "dimmed";
}

/** Narrow primitive selector for `SdRelationshipEdge` (zero object allocations per render). */
export function resolveEdgeScenarioRole(
  highlight: SdScenarioHighlightState,
  relationshipId: string,
): SdScenarioVisualRole {
  if (!highlight.flowId || highlight.beats.length === 0) return "none";
  if (highlight.activeBeatIndex === null) {
    return highlight.participatingRelationshipIds.has(relationshipId) ? "overview" : "dimmed";
  }
  if (highlight.activeRelationshipIds.has(relationshipId)) return "active";
  if (highlight.completedRelationshipIds.has(relationshipId)) return "completed";
  return "dimmed";
}
