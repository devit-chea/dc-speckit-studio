import { Theme } from "@astryxdesign/core/theme";
import type {
  CanonicalSystemDesignDocument,
  SdDiagnostic,
  WaivedSdDiagnostic,
} from "@speckit-studio/client/browser";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { defaultThemeSlug, themes } from "../../../astryx-themes";
import { SdDiagnosticsPanel } from "../sd-diagnostics-panel";
import { SdElementInspector } from "../sd-element-inspector";
import { SdGovernancePanel } from "../sd-governance-panel";

const wrap = (node: React.ReactNode) =>
  renderToStaticMarkup(
    <Theme theme={themes[defaultThemeSlug]} mode="light">
      {node}
    </Theme>,
  );

function makeHybridModel(): CanonicalSystemDesignDocument {
  return {
    projectId: "hybrid-bank",
    name: "Hybrid Field Banking",
    description: "Offline-first mobile + on-prem HA banking",
    profiles: ["mobile_desktop_offline", "enterprise_on_prem"],
    revision: 2,
    boundedContexts: [
      { id: "bc_1", key: "bc_field", name: "Field Ops", description: "", owner: "Mobile", colorToken: "blue", createdAt: "", updatedAt: "" },
    ],
    trustBoundaries: [
      { id: "tb_1", key: "tb_client", name: "Untrusted Device", securityTier: "client_device", description: "", colorToken: "amber", createdAt: "", updatedAt: "" },
    ],
    elements: [
      {
        id: "el_mob",
        key: "field_mobile",
        name: "Field Mobile App",
        kind: "container",
        subtype: "mobile_app",
        customStereotype: "Offline Field Client",
        parentElementId: null,
        boundedContextId: "bc_1",
        trustBoundaryId: "tb_1",
        technology: "Flutter",
        responsibility: "Captures offline prospects",
        owner: "Mobile Team",
        criticality: "critical",
        tags: ["offline-first"],
        notes: "",
        createdAt: "",
        updatedAt: "",
      },
    ],
    relationships: [],
    deploymentNodes: [
      {
        id: "dn_1",
        key: "dc_bank",
        parentNodeId: null,
        name: "Bank Private DC",
        nodeKind: "on_prem_datacenter",
        environment: "production",
        technology: "RHEL 9",
        trustBoundaryId: null,
        notes: "",
        createdAt: "",
        updatedAt: "",
      },
    ],
    deploymentPlacements: [],
    runtimeFlows: [],
    nfrs: [
      {
        id: "nfr_1",
        key: "nfr_offline",
        category: "offline_resilience",
        title: "72h Offline Queue",
        targetMetric: "Zero data loss over 72h offline",
        priority: "must",
        rationale: "Field agents work in rural zones",
        verificationApproach: "Airplane mode soak test",
        linkedElementIds: ["el_mob"],
        createdAt: "",
        updatedAt: "",
      },
    ],
    capacityEstimates: [
      {
        id: "cap_ai",
        key: "cap_copilot",
        name: "Copilot LLM",
        workloadModel: "ai_llm_inference",
        inputs: { requestsPerMinute: 120, avgInputTokens: 1500, avgOutputTokens: 500 },
        computedMetrics: { peakTokensPerSec: 12000, estimatedMonthlyCostUsd: 6220.8 },
        dau: 0,
        requestsPerUserPerDay: 0,
        readWriteRatio: "10:1",
        peakMultiplier: 1,
        avgRequestKb: 0,
        avgResponseKb: 0,
        avgRecordKb: 0,
        retentionYears: 0,
        cacheHotRatio: 0,
        computedAvgRps: 2,
        computedPeakRps: 6,
        computedIngressMbps: 0,
        computedEgressMbps: 0,
        computedDailyStorageGb: 0,
        computedTotalStorageGb: 0,
        computedCacheGb: 0,
        notes: "",
        createdAt: "",
        updatedAt: "",
      },
    ],
    adrs: [
      {
        id: "adr_1",
        adrNumber: 1,
        title: "Single HSM Pilot",
        status: "accepted",
        context: "",
        decision: "Single HSM",
        consequences: "",
        supersededByAdrId: null,
        linkedElementIds: [],
        createdAt: "",
        updatedAt: "",
      },
    ],
    diagnosticWaivers: [],
    views: [],
  };
}

describe("003-universal-system-design UI parity", () => {
  it("renders custom stereotype, universal metadata controls, and Manage placements button in SdElementInspector", () => {
    const model = makeHybridModel();
    const html = wrap(
      <SdElementInspector
        model={model}
        selectedElementId="el_mob"
        diagnostics={[]}
        isReadonly={false}
        onSelectElement={vi.fn()}
        onApplyOperations={vi.fn().mockResolvedValue(undefined)}
        onRequestDeleteElement={vi.fn()}
        onOpenManageDeployments={vi.fn()}
      />,
    );
    expect(html).toContain("Offline Field Client");
    expect(html).toContain("Custom Stereotype");
    expect(html).toContain("Tags (comma-separated)");
    expect(html).toContain("Manage");
    expect(html).toContain('stereotype=&quot;Offline Field Client&quot;');
  });

  it("renders expanded NFR categories in SdGovernancePanel", () => {
    const model = makeHybridModel();
    const html = wrap(
      <SdGovernancePanel
        model={model}
        isReadonly={false}
        onApplyOperations={vi.fn().mockResolvedValue(undefined)}
        onSelectElement={vi.fn()}
      />,
    );
    expect(html).toContain("offline_resilience");
    expect(html).toContain("72h Offline Queue");
    expect(html).toContain("Capacity (1)");
  });

  it("renders active diagnostics, waived badge count, and Waive button in SdDiagnosticsPanel", () => {
    const activeDiag: SdDiagnostic = {
      id: "spof_1",
      code: "CRITICAL_SPOF",
      severity: "warning",
      message: "Critical HSM has no redundant placement",
      entityType: "element",
      entityId: "el_mob",
      suggestion: "Add replicas or waive",
    };
    const waived: WaivedSdDiagnostic = {
      diagnostic: activeDiag,
      waiver: {
        id: "waiv_1",
        code: "CRITICAL_SPOF",
        entityType: "element",
        entityId: "el_mob",
        rationale: "Single HSM with 4h cold spare",
        adrId: "adr_1",
        createdAt: "",
        updatedAt: "",
      },
    };
    const html = wrap(
      <SdDiagnosticsPanel
        diagnostics={[activeDiag]}
        waivedDiagnostics={[waived]}
        adrs={makeHybridModel().adrs}
        summary={{ errors: 0, warnings: 1, waived: 1 }}
        isReadonly={false}
        onJumpToElement={vi.fn()}
        onApplyOperations={vi.fn().mockResolvedValue(undefined)}
      />,
    );
    expect(html).toContain("1 waived");
    expect(html).toContain("Waived (1)");
    expect(html).toContain("Waive");
  });
});
