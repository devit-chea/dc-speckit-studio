import { Theme } from "@astryxdesign/core/theme";
import type {
  ArchitectureElementRecord,
  ArchitectureRelationshipRecord,
  RuntimeFlowRecord,
  RuntimeFlowStepRecord,
} from "@speckit-studio/client/browser";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { defaultThemeSlug, themes } from "../../../astryx-themes";
import { SdCanvasStoreProvider } from "../canvas-store/sd-canvas-provider";
import { createSdCanvasStore } from "../canvas-store/sd-canvas-store";
import { SdConnectorHud } from "../sd-connector-hud";
import { SdScenarioExplainerHud } from "../sd-scenario-explainer-hud";
import {
  buildScenarioBeats,
  matchStepRelationshipId,
  resolveEdgeScenarioRole,
  resolveElementScenarioRole,
  resolveScenarioHighlight,
} from "../sd-scenario-presentation";

function makeElement(id: string, name: string, trustBoundaryId: string | null = null): ArchitectureElementRecord {
  return {
    id,
    key: id,
    name,
    kind: "container",
    subtype: "service",
    customStereotype: "",
    technology: "TypeScript",
    responsibility: name,
    parentElementId: null,
    boundedContextId: null,
    trustBoundaryId,
    owner: "Platform",
    criticality: "medium",
    tags: [],
    notes: "",
    createdAt: "",
    updatedAt: "",
  };
}

function makeRel(
  id: string,
  sourceElementId: string,
  targetElementId: string,
  extra: Partial<ArchitectureRelationshipRecord> = {},
): ArchitectureRelationshipRecord {
  return {
    id,
    key: id,
    sourceElementId,
    targetElementId,
    label: `${sourceElementId} to ${targetElementId}`,
    protocol: "HTTPS",
    communicationMode: "sync",
    dataClassification: "internal",
    authMechanism: "JWT",
    encryptionNote: "TLS 1.3",
    latencyBudgetMs: 120,
    throughputNote: "500 rps",
    notes: "",
    createdAt: "",
    updatedAt: "",
    ...extra,
  };
}

function makeStep(
  id: string,
  stepOrder: number,
  sourceElementId: string,
  targetElementId: string,
  extra: Partial<RuntimeFlowStepRecord> = {},
): RuntimeFlowStepRecord {
  return {
    id,
    flowId: "flow_checkout",
    stepOrder,
    stepLabel: String(stepOrder),
    stepType: "sequential",
    sourceElementId,
    targetElementId,
    relationshipId: null,
    description: `Step ${stepOrder}`,
    conditionLabel: "",
    payloadSummary: "",
    failureModeNote: "",
    createdAt: "",
    updatedAt: "",
    ...extra,
  };
}

const ELEMENTS = [
  makeElement("el_client", "Web Client", "tb_public"),
  makeElement("el_api", "API Gateway", "tb_private"),
  makeElement("el_pay", "Payment Service", "tb_private"),
  makeElement("el_audit", "Audit Log", "tb_private"),
  makeElement("el_hidden", "Offline Warehouse", "tb_private"),
];

const EL_MAP = new Map(ELEMENTS.map((e) => [e.id, e]));

const RELATIONSHIPS = [
  makeRel("rel_client_api", "el_client", "el_api", { label: "POST /checkout", protocol: "HTTPS" }),
  makeRel("rel_api_pay_sync", "el_api", "el_pay", { label: "Authorize card", protocol: "gRPC", communicationMode: "sync" }),
  makeRel("rel_api_pay_async", "el_api", "el_pay", { label: "PaymentRequested", protocol: "Kafka", communicationMode: "async" }),
  makeRel("rel_api_audit", "el_api", "el_audit", { label: "Append audit entry", protocol: "Kafka", communicationMode: "async" }),
];

const FLOW: RuntimeFlowRecord = {
  id: "flow_checkout",
  key: "checkout",
  name: "Checkout & Payment",
  description: "End-to-end customer checkout flow with parallel audit fan-out.",
  boundedContextId: null,
  steps: [
    makeStep("st_1", 1, "el_client", "el_api", {
      stepLabel: "1",
      description: "Submit order checkout request",
      payloadSummary: "{ cartId, amountCents }",
    }),
    makeStep("st_2a", 2, "el_api", "el_pay", {
      stepLabel: "2a",
      stepType: "parallel",
      relationshipId: "rel_api_pay_async",
      description: "Publish async payment authorization event",
      conditionLabel: "Card token valid",
      payloadSummary: "PaymentRequestedEvent",
      failureModeNote: "Retry 3x then route to DLQ",
    }),
    makeStep("st_2b", 2, "el_api", "el_audit", {
      stepLabel: "2b",
      stepType: "parallel",
      description: "Record immutable checkout audit trail",
    }),
    makeStep("st_3", 3, "el_pay", "el_hidden", {
      stepLabel: "3",
      stepType: "async",
      description: "Sync settlement record to offline warehouse",
    }),
  ],
  createdAt: "",
  updatedAt: "",
};

const VISIBLE_IDS = new Set(["el_client", "el_api", "el_pay", "el_audit"]);

describe("System Design Scenario Presentation & Live Flow Playback", () => {
  it("groups parallel steps sharing stepOrder into a single beat and resolves exact relationshipId over pair fallback", () => {
    const beats = buildScenarioBeats(FLOW, RELATIONSHIPS, VISIBLE_IDS);
    expect(beats).toHaveLength(3);

    // Beat 0: single linear step
    expect(beats[0]!.displayLabel).toBe("1");
    expect(beats[0]!.isParallel).toBe(false);
    expect(beats[0]!.relationshipIds).toEqual(["rel_client_api"]);

    // Beat 1: parallel group (2a + 2b) matching exact rel_api_pay_async (not rel_api_pay_sync!)
    expect(beats[1]!.displayLabel).toBe("2a · 2b");
    expect(beats[1]!.isParallel).toBe(true);
    expect(beats[1]!.steps).toHaveLength(2);
    expect(beats[1]!.steps[0]!.matchedRelationshipId).toBe("rel_api_pay_async");
    expect(beats[1]!.steps[1]!.matchedRelationshipId).toBe("rel_api_audit");
    expect(beats[1]!.relationshipIds).toEqual(["rel_api_pay_async", "rel_api_audit"]);
    expect(matchStepRelationshipId(FLOW.steps[1]!, RELATIONSHIPS)).toBe("rel_api_pay_async");

    // Beat 2: off-view element & missing wire handled cleanly without crashing
    expect(beats[2]!.steps[0]!.matchedRelationshipId).toBeNull();
    expect(beats[2]!.steps[0]!.missingElementIds).toEqual(["el_hidden"]);
    expect(beats[2]!.visibleElementIds).toEqual(["el_pay"]);
  });

  it("computes 3-state visual roles (active, completed trail, overview, dimmed) and exact per-relationship badges", () => {
    // Overview state (activeBeatIndex = null)
    const overview = resolveScenarioHighlight(FLOW, null, RELATIONSHIPS, VISIBLE_IDS);
    expect(resolveElementScenarioRole(overview, "el_client")).toBe("overview");
    expect(resolveEdgeScenarioRole(overview, "rel_api_pay_async")).toBe("overview");
    expect(resolveEdgeScenarioRole(overview, "rel_api_pay_sync")).toBe("dimmed");
    expect(overview.stepBadgesByRelationshipId.get("rel_api_pay_async")).toEqual(["2a"]);
    expect(overview.stepBadgesByRelationshipId.get("rel_api_pay_sync")).toBeUndefined();
    expect(overview.offViewElementIds.has("el_hidden")).toBe(true);

    // Beat 1 active -> Beat 0 elements & edges remain in completed trail; unrelated sync wire is dimmed
    const beat1 = resolveScenarioHighlight(FLOW, 1, RELATIONSHIPS, VISIBLE_IDS, overview);
    expect(beat1.stepBadgesByRelationshipId).toBe(overview.stepBadgesByRelationshipId);
    expect(resolveElementScenarioRole(beat1, "el_api")).toBe("active");
    expect(resolveElementScenarioRole(beat1, "el_pay")).toBe("active");
    expect(resolveElementScenarioRole(beat1, "el_audit")).toBe("active");
    expect(resolveElementScenarioRole(beat1, "el_client")).toBe("completed");
    expect(resolveEdgeScenarioRole(beat1, "rel_api_pay_async")).toBe("active");
    expect(resolveEdgeScenarioRole(beat1, "rel_api_audit")).toBe("active");
    expect(resolveEdgeScenarioRole(beat1, "rel_client_api")).toBe("completed");
    expect(resolveEdgeScenarioRole(beat1, "rel_api_pay_sync")).toBe("dimmed");
  });

  it("drives full Play/Pause/Resume/Tick/Loop/Speed/Jump/Exit state machine in SdCanvasStore (including read-only mode)", () => {
    const store = createSdCanvasStore();
    const { actions } = store.getState();

    actions.syncWorkspaceContext({
      projectId: "proj_1",
      viewId: "view_sys",
      viewZoom: 0.9,
      isReadonly: true,
      selectedElementId: null,
      visibleElementIds: VISIBLE_IDS,
      visibleRelationships: RELATIONSHIPS,
      activeFlow: null, // General non-flow view!
      runtimeFlows: [FLOW],
    });

    // Present & auto-play directly on a read-only non-flow view
    actions.presentScenario("flow_checkout", { autoPlay: true });
    expect(store.getState().presentedFlowId).toBe("flow_checkout");
    expect(store.getState().activeBeatIndex).toBe(0);
    expect(store.getState().isScenarioPlaying).toBe(true);
    expect(store.getState().isScenarioCompleted).toBe(false);

    // Tick through all 3 beats (non-loop finishes cleanly on final beat)
    actions.advanceScenarioTick();
    expect(store.getState().activeBeatIndex).toBe(1);
    actions.advanceScenarioTick();
    expect(store.getState().activeBeatIndex).toBe(2);
    actions.advanceScenarioTick();
    expect(store.getState().isScenarioPlaying).toBe(false);
    expect(store.getState().isScenarioCompleted).toBe(true);
    expect(store.getState().activeBeatIndex).toBe(2);

    // Play from completed restarts at beat 0; enabling Loop wraps 2 -> 0
    actions.toggleScenarioLooping();
    actions.playScenario();
    expect(store.getState().activeBeatIndex).toBe(0);
    expect(store.getState().isScenarioPlaying).toBe(true);
    actions.advanceScenarioTick();
    actions.advanceScenarioTick();
    actions.advanceScenarioTick();
    expect(store.getState().activeBeatIndex).toBe(0);
    expect(store.getState().isScenarioPlaying).toBe(true);

    // Speed, pause, manual jump, auto-follow yield & recenter
    actions.setPlaybackSpeed("fast");
    expect(store.getState().playbackSpeed).toBe("fast");
    actions.jumpToScenarioBeat(1);
    expect(store.getState().isScenarioPlaying).toBe(false);
    expect(store.getState().activeBeatIndex).toBe(1);

    actions.yieldAutoFollowCamera();
    expect(store.getState().isCameraFollowYielded).toBe(true);
    const prevRecenter = store.getState().cameraRecenterVersion;
    actions.recenterScenarioCamera();
    expect(store.getState().isCameraFollowYielded).toBe(false);
    expect(store.getState().cameraRecenterVersion).toBe(prevRecenter + 1);

    // Renderer switch to Mermaid pauses auto-playback cleanly
    actions.playScenario();
    expect(store.getState().isScenarioPlaying).toBe(true);
    actions.setRenderer("mermaid");
    expect(store.getState().isScenarioPlaying).toBe(false);

    // Exit clears all scenario overlays
    actions.exitScenarioPresentation();
    expect(store.getState().presentedFlowId).toBeNull();
    expect(store.getState().activeBeatIndex).toBeNull();
    expect(store.getState().scenarioHighlight.beats).toHaveLength(0);
  });

  it("renders bottom Scenario Explainer with parallel branches, condition/payload/failure notes, and reverts to connector HUD on idle/hover-peek", () => {
    const store = createSdCanvasStore();
    // React's renderToStaticMarkup reads Zustand's getInitialState server snapshot
    store.getInitialState = store.getState;
    store.getState().actions.syncWorkspaceContext({
      projectId: "proj_1",
      viewId: "view_sys",
      viewZoom: 0.9,
      isReadonly: false,
      selectedElementId: null,
      visibleElementIds: VISIBLE_IDS,
      visibleRelationships: RELATIONSHIPS,
      activeFlow: null,
      runtimeFlows: [FLOW],
    });

    // 1. Active Beat 1 (parallel 2a + 2b with rich explainer metadata & connector SLA)
    store.getState().actions.presentScenario("flow_checkout", { autoPlay: false, startAtBeat: 1 });
    const explainerHtml = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]} mode="light">
        <SdCanvasStoreProvider store={store}>
          <SdConnectorHud
            visibleRelationships={RELATIONSHIPS}
            elMap={EL_MAP}
            runtimeFlows={[FLOW]}
            isReadonly={false}
            onShowFullScenario={vi.fn()}
          />
        </SdCanvasStoreProvider>
      </Theme>,
    );
    expect(explainerHtml).toContain('aria-label="Scenario presentation explainer"');
    expect(explainerHtml).toContain("Checkout &amp; Payment");
    expect(explainerHtml).toContain("Step 2 of 3");
    expect(explainerHtml).toContain("Parallel (2)");
    expect(explainerHtml).toContain("If: Card token valid");
    expect(explainerHtml).toContain("Payload: PaymentRequestedEvent");
    expect(explainerHtml).toContain("Failure / fallback: Retry 3x then route to DLQ");
    expect(explainerHtml).toContain("Record immutable checkout audit trail");
    expect(explainerHtml).toContain("SLA: 120ms");
    expect(explainerHtml).toContain('aria-current="step"');

    // 2. Paused hover-peek over an unrelated connector temporarily shows connector details without losing beat 1
    store.getState().actions.setHoveredEdgeId("rel_api_pay_sync");
    const peekHtml = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]} mode="light">
        <SdCanvasStoreProvider store={store}>
          <SdConnectorHud
            visibleRelationships={RELATIONSHIPS}
            elMap={EL_MAP}
            runtimeFlows={[FLOW]}
            isReadonly={false}
          />
        </SdCanvasStoreProvider>
      </Theme>,
    );
    expect(peekHtml).toContain('aria-label="Focused connector details"');
    expect(peekHtml).toContain("Authorize card");
    expect(peekHtml).toContain("Step 2/3");
    expect(store.getState().activeBeatIndex).toBe(1);

    // 3. Beat 2 renders off-view notice with one-click Show full scenario button
    store.getState().actions.setHoveredEdgeId(null);
    store.getState().actions.jumpToScenarioBeat(2);
    const offViewHtml = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]} mode="light">
        <SdCanvasStoreProvider store={store}>
          <SdScenarioExplainerHud
            flow={FLOW}
            visibleRelationships={RELATIONSHIPS}
            elMap={EL_MAP}
            isReadonly={false}
            onShowFullScenario={vi.fn()}
          />
        </SdCanvasStoreProvider>
      </Theme>,
    );
    expect(offViewHtml).toContain("Outside current view: Offline Warehouse");
    expect(offViewHtml).toContain("Show full scenario");

    // 4. Empty scenario (0 steps) shows helpful empty state
    const emptyFlow: RuntimeFlowRecord = { ...FLOW, id: "flow_empty", name: "Empty Flow", steps: [] };
    store.getState().actions.syncWorkspaceContext({
      projectId: "proj_1",
      viewId: "view_sys",
      viewZoom: 0.9,
      isReadonly: false,
      selectedElementId: null,
      visibleElementIds: VISIBLE_IDS,
      visibleRelationships: RELATIONSHIPS,
      activeFlow: null,
      runtimeFlows: [FLOW, emptyFlow],
    });
    store.getState().actions.presentScenario("flow_empty", { autoPlay: true });
    expect(store.getState().isScenarioPlaying).toBe(false);
    const emptyHtml = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]} mode="light">
        <SdCanvasStoreProvider store={store}>
          <SdConnectorHud
            visibleRelationships={RELATIONSHIPS}
            elMap={EL_MAP}
            runtimeFlows={[FLOW, emptyFlow]}
            isReadonly={false}
            onOpenFlowsStudio={vi.fn()}
          />
        </SdCanvasStoreProvider>
      </Theme>,
    );
    expect(emptyHtml).toContain("This scenario has no steps yet");
    expect(emptyHtml).toContain("Open Flows Studio");
  });
});
