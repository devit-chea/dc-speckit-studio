export const SYSTEM_PROFILE_VALUES = [
  "general_hybrid",
  "web_saas",
  "modular_monolith",
  "mobile_desktop_offline",
  "data_streaming",
  "ai_ml_agentic",
  "iot_embedded_edge",
  "enterprise_on_prem",
  "realtime_gaming_p2p",
  "library_sdk_cli",
] as const;
export type SystemProfile = (typeof SYSTEM_PROFILE_VALUES)[number];

export const SECURITY_TIER_VALUES = [
  "public",
  "client_device",
  "edge_field",
  "dmz",
  "partner_b2b",
  "internal",
  "restricted",
  "air_gapped",
  "external",
] as const;
export type SecurityTier = (typeof SECURITY_TIER_VALUES)[number];

export const ELEMENT_KIND_VALUES = ["actor", "system", "container", "component", "external_system"] as const;
export type ElementKind = (typeof ELEMENT_KIND_VALUES)[number];

export const ELEMENT_SUBTYPE_VALUES = [
  "default",
  "other",
  "human_user",
  "internal_operator",
  "organization_partner",
  "automated_bot",
  "hardware_actor",
  "saas_platform",
  "monolith_system",
  "client_suite",
  "data_platform",
  "ai_platform",
  "embedded_product",
  "enterprise_system",
  "web_app",
  "mobile_app",
  "desktop_app",
  "cli_app",
  "browser_extension",
  "service",
  "worker",
  "scheduler",
  "serverless_function",
  "api_gateway",
  "load_balancer",
  "cdn",
  "firewall_waf",
  "service_mesh",
  "database",
  "embedded_db",
  "cache",
  "queue",
  "event_stream",
  "object_storage",
  "search_index",
  "data_warehouse",
  "vector_store",
  "file_system",
  "ai_agent",
  "llm_runtime",
  "ml_pipeline",
  "tool_server",
  "firmware",
  "edge_gateway",
  "sensor_actuator",
  "hsm_security",
  "api_handler",
  "domain_service",
  "repository_dao",
  "adapter_connector",
  "ui_module",
  "middleware",
  "state_store",
  "background_processor",
  "ml_model",
  "driver_hal",
  "plugin_extension",
  "saas_api",
  "payment_clearing",
  "identity_provider",
  "data_feed",
  "regulatory_system",
  "legacy_mainframe",
  "partner_b2b",
] as const;
export type ElementSubtype = (typeof ELEMENT_SUBTYPE_VALUES)[number];

export type CriticalityTier = "critical" | "high" | "medium" | "low";

export const COMMUNICATION_MODE_VALUES = [
  "sync",
  "async",
  "streaming",
  "batch",
  "bidirectional",
  "pubsub",
  "offline_sync",
  "local_ipc",
] as const;
export type CommunicationMode = (typeof COMMUNICATION_MODE_VALUES)[number];

export const DATA_CLASSIFICATION_VALUES = [
  "public",
  "internal",
  "confidential",
  "pii",
  "pci",
  "phi",
  "financial_regulated",
  "secret_key",
  "telemetry",
] as const;
export type DataClassification = (typeof DATA_CLASSIFICATION_VALUES)[number];

export const DEPLOYMENT_NODE_KIND_VALUES = [
  "environment",
  "region",
  "availability_zone",
  "vpc",
  "subnet",
  "cluster",
  "compute_node",
  "managed_service",
  "on_prem_datacenter",
  "physical_host",
  "edge_gateway",
  "iot_device",
  "user_device",
  "cdn_edge",
  "air_gapped_enclave",
  "saas_hosted",
] as const;
export type DeploymentNodeKind = (typeof DEPLOYMENT_NODE_KIND_VALUES)[number];

export const SCALING_MODE_VALUES = [
  "fixed",
  "horizontal_auto",
  "serverless",
  "active_active",
  "active_passive",
  "per_user_device",
  "per_tenant",
  "embedded_single_node",
  "batch_ephemeral",
  "edge_distributed",
] as const;
export type ScalingMode = (typeof SCALING_MODE_VALUES)[number];

export type FlowStepType = "sequential" | "branch" | "parallel" | "async";
export type ViewType = "context" | "container" | "component" | "deployment" | "flow" | "custom";
export type ViewDensity = "auto" | "full" | "compact" | "minimal";

export const NFR_CATEGORY_VALUES = [
  "availability",
  "latency",
  "throughput",
  "scalability",
  "reliability_dr",
  "security",
  "compliance",
  "consistency",
  "durability",
  "observability",
  "maintainability",
  "offline_resilience",
  "safety_determinism",
  "resource_power",
  "usability_accessibility",
  "ai_quality",
  "cost",
] as const;
export type NfrCategory = (typeof NFR_CATEGORY_VALUES)[number];

export const CAPACITY_WORKLOAD_MODEL_VALUES = [
  "user_traffic",
  "event_stream",
  "batch_pipeline",
  "ai_llm_inference",
  "client_embedded",
] as const;
export type CapacityWorkloadModel = (typeof CAPACITY_WORKLOAD_MODEL_VALUES)[number];

export const DIAGNOSTIC_CODE_VALUES = [
  "PUBLIC_TO_DATASTORE",
  "TRUST_BOUNDARY_UNSECURED",
  "CIRCULAR_SYNC_DEPENDENCY",
  "CRITICAL_SPOF",
  "ORPHAN_ELEMENT",
  "BROKEN_FLOW_REFERENCE",
  "INVALID_HIERARCHY",
  "MISSING_PROTOCOL",
  "MISSING_OWNER_CRITICAL",
  "DUPLICATE_KEY",
] as const;
export type SdDiagnosticCode = (typeof DIAGNOSTIC_CODE_VALUES)[number];
export type NfrPriority = "must" | "should" | "could";
export type AdrStatus = "proposed" | "accepted" | "deprecated" | "superseded";
export type ConversationScope = "selected_element" | "active_view" | "bounded_context" | "project_summary";
export type ConversationStatus = "draft" | "active" | "idle" | "ended" | "error";
export type ProposalSource = "mcp_agent" | "fenced_fallback" | "import";
export type ProposalStatus = "pending" | "applied" | "rejected" | "superseded";
export type SdExportFormat = "sdsl" | "mermaid" | "markdown" | "json" | "drawio";
export type SdImportFormat = "sdsl" | "mermaid" | "json";
export type DiagnosticSeverity = "error" | "warning";

export interface SdProjectCounts {
  elements: number;
  relationships: number;
  views: number;
  flows: number;
  nfrs: number;
  capacityEstimates: number;
  adrs: number;
  conversations: number;
}

export interface SdProjectSummary {
  id: string;
  name: string;
  description: string;
  profiles?: SystemProfile[];
  revision: number;
  workspaceId: string;
  workspacePath: string;
  counts: SdProjectCounts;
  createdAt: string;
  updatedAt: string;
}

export interface BoundedContextRecord {
  id: string;
  key: string;
  name: string;
  description: string;
  owner: string;
  colorToken: string;
  createdAt: string;
  updatedAt: string;
}

export interface TrustBoundaryRecord {
  id: string;
  key: string;
  name: string;
  securityTier: SecurityTier;
  description: string;
  colorToken: string;
  createdAt: string;
  updatedAt: string;
}

export interface ArchitectureElementRecord {
  id: string;
  key: string;
  name: string;
  kind: ElementKind;
  subtype: ElementSubtype;
  customStereotype?: string;
  parentElementId: string | null;
  boundedContextId: string | null;
  trustBoundaryId: string | null;
  technology: string;
  responsibility: string;
  owner: string;
  criticality: CriticalityTier;
  tags: string[];
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface ArchitectureRelationshipRecord {
  id: string;
  key: string;
  sourceElementId: string;
  targetElementId: string;
  label: string;
  communicationMode: CommunicationMode;
  protocol: string;
  authMechanism: string;
  encryptionNote: string;
  dataClassification: DataClassification;
  latencyBudgetMs: number | null;
  throughputNote: string;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface DeploymentNodeRecord {
  id: string;
  key: string;
  parentNodeId: string | null;
  name: string;
  nodeKind: DeploymentNodeKind;
  environment: string;
  technology: string;
  trustBoundaryId: string | null;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface DeploymentPlacementRecord {
  id: string;
  deploymentNodeId: string;
  elementId: string;
  replicas: number;
  scalingMode: ScalingMode;
  redundancyNote: string;
  createdAt: string;
  updatedAt: string;
}

export interface RuntimeFlowStepRecord {
  id: string;
  flowId: string;
  stepOrder: number;
  stepLabel: string;
  stepType: FlowStepType;
  sourceElementId: string;
  targetElementId: string;
  relationshipId: string | null;
  description: string;
  conditionLabel: string;
  payloadSummary: string;
  failureModeNote: string;
  createdAt: string;
  updatedAt: string;
}

export interface RuntimeFlowRecord {
  id: string;
  key: string;
  name: string;
  description: string;
  boundedContextId: string | null;
  steps: RuntimeFlowStepRecord[];
  createdAt: string;
  updatedAt: string;
}

export interface NfrRecord {
  id: string;
  key: string;
  category: NfrCategory;
  title: string;
  targetMetric: string;
  priority: NfrPriority;
  rationale: string;
  verificationApproach: string;
  linkedElementIds: string[];
  createdAt: string;
  updatedAt: string;
}

export type CapacityWorkloadInputs = Record<string, number | string>;
export type CapacityComputedMetrics = Record<string, number>;

export interface CapacityEstimateRecord {
  id: string;
  key: string;
  name: string;
  workloadModel?: CapacityWorkloadModel;
  inputs?: CapacityWorkloadInputs;
  computedMetrics?: CapacityComputedMetrics;
  dau: number;
  requestsPerUserPerDay: number;
  readWriteRatio: string;
  peakMultiplier: number;
  avgRequestKb: number;
  avgResponseKb: number;
  avgRecordKb: number;
  retentionYears: number;
  cacheHotRatio: number;
  computedAvgRps: number;
  computedPeakRps: number;
  computedIngressMbps: number;
  computedEgressMbps: number;
  computedDailyStorageGb: number;
  computedTotalStorageGb: number;
  computedCacheGb: number;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface AdrRecord {
  id: string;
  adrNumber: number;
  title: string;
  status: AdrStatus;
  context: string;
  decision: string;
  consequences: string;
  supersededByAdrId: string | null;
  linkedElementIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface ViewNodeLayout {
  id: string;
  targetKind: "element" | "deployment_node";
  elementId: string | null;
  deploymentNodeId: string | null;
  x: number;
  y: number;
  width: number | null;
  height: number | null;
  isCollapsed: boolean;
}

export interface ViewFrameLayout {
  id: string;
  frameKind: "bounded_context" | "trust_boundary" | "custom";
  boundedContextId: string | null;
  trustBoundaryId: string | null;
  label: string;
  colorToken: string;
  x: number;
  y: number;
  width: number;
  height: number;
  isCollapsed: boolean;
}

export interface ViewNoteLayout {
  id: string;
  text: string;
  colorToken: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ArchitectureViewSummary {
  id: string;
  key: string;
  name: string;
  viewType: ViewType;
  scopeElementId: string | null;
  boundedContextId: string | null;
  flowId: string | null;
  density: ViewDensity;
  activePerspective: string;
  nodeCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface ArchitectureViewDocument extends ArchitectureViewSummary {
  isGridVisible: boolean;
  isSnapToGrid: boolean;
  viewport: { x: number; y: number; zoom: number };
  nodes: ViewNodeLayout[];
  frames: ViewFrameLayout[];
  notes: ViewNoteLayout[];
}

export interface DiagnosticWaiverRecord {
  id: string;
  code: SdDiagnosticCode;
  entityType: "element" | "relationship" | "flow" | "adr" | "deployment_node";
  entityId: string;
  entityKey?: string;
  rationale: string;
  adrId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface WaivedSdDiagnostic {
  diagnostic: SdDiagnostic;
  waiver: DiagnosticWaiverRecord;
}

export interface CanonicalSystemDesignDocument {
  projectId: string;
  name: string;
  description: string;
  profiles?: SystemProfile[];
  revision: number;
  boundedContexts: BoundedContextRecord[];
  trustBoundaries: TrustBoundaryRecord[];
  elements: ArchitectureElementRecord[];
  relationships: ArchitectureRelationshipRecord[];
  deploymentNodes: DeploymentNodeRecord[];
  deploymentPlacements: DeploymentPlacementRecord[];
  runtimeFlows: RuntimeFlowRecord[];
  nfrs: NfrRecord[];
  capacityEstimates: CapacityEstimateRecord[];
  adrs: AdrRecord[];
  diagnosticWaivers?: DiagnosticWaiverRecord[];
  views: ArchitectureViewDocument[];
}

export interface SdDiagnostic {
  id: string;
  code: SdDiagnosticCode;
  severity: DiagnosticSeverity;
  message: string;
  entityType: "element" | "relationship" | "flow" | "adr" | "deployment_node";
  entityId: string;
  entityKey?: string;
  suggestion: string;
}

export interface SdDiagnosticsSummary {
  errors: number;
  warnings: number;
  waived?: number;
}

export interface SdBlastRadius {
  isDestructive: boolean;
  affectedElementKeys: string[];
  affectedRelationshipKeys: string[];
  affectedViewKeys: string[];
  affectedFlowKeys: string[];
  affectedDeploymentNodeKeys: string[];
  affectedNfrKeys: string[];
  affectedAdrNumbers: number[];
  summary: string;
}

export interface SdProposalValidation {
  valid: boolean;
  errors: Array<{ opIndex: number; message: string }>;
  warnings: string[];
  postApplyDiagnosticsSummary: SdDiagnosticsSummary;
  diagnosticsDelta: {
    errorsDelta: number;
    warningsDelta: number;
  };
}

export interface SdProposalDocument {
  id: string;
  projectId: string;
  conversationId: string | null;
  sessionId: string | null;
  title: string;
  rationale: string;
  source: ProposalSource;
  baseRevision: number;
  status: ProposalStatus;
  operations: SystemDesignMutationOp[];
  validation: SdProposalValidation;
  blastRadius: SdBlastRadius;
  appliedRevision: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface SdSnapshotSummary {
  id: string;
  projectId: string;
  revision: number;
  label: string;
  author: "user" | "agent";
  createdAt: string;
  updatedAt: string;
}

export interface SdStructuralDiff {
  fromLabel: string;
  toLabel: string;
  elements: { added: string[]; removed: string[]; modified: string[] };
  relationships: { added: string[]; removed: string[]; modified: string[] };
  flows: { added: string[]; removed: string[]; modified: string[] };
  nfrs: { added: string[]; removed: string[]; modified: string[] };
  capacityEstimates: { added: string[]; removed: string[]; modified: string[] };
  adrs: { added: number[]; removed: number[]; modified: number[] };
}

export interface SdConversationSummary {
  id: string;
  projectId: string;
  gatewaySessionId: string | null;
  harnessSessionId: string | null;
  agentId: string | null;
  agentLabel: string | null;
  title: string;
  defaultScope: ConversationScope;
  status: ConversationStatus;
  isArchived: boolean;
  lastActivityAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface SdSearchHit {
  entityType: "element" | "relationship" | "deployment_node" | "flow" | "nfr" | "capacity" | "adr";
  id: string;
  key: string;
  name: string;
  kind: string;
  snippet: string;
}

export interface SdElementNeighborhood {
  revision: number;
  centerElement: ArchitectureElementRecord;
  parent: ArchitectureElementRecord | null;
  children: ArchitectureElementRecord[];
  neighbors: ArchitectureElementRecord[];
  relationships: ArchitectureRelationshipRecord[];
  placements: Array<DeploymentPlacementRecord & { deploymentNodeName: string; environment: string }>;
  flows: Array<{ id: string; key: string; name: string; stepNumbers: number[] }>;
  nfrs: NfrRecord[];
  adrs: AdrRecord[];
  diagnostics: SdDiagnostic[];
}

export interface FlowStepInput {
  stepOrder?: number;
  stepLabel?: string;
  stepType?: FlowStepType;
  sourceKeyOrId: string;
  targetKeyOrId: string;
  relationshipKeyOrId?: string | null;
  description: string;
  conditionLabel?: string;
  payloadSummary?: string;
  failureModeNote?: string;
}

export type SystemDesignMutationOp =
  | { op: "create_bounded_context"; key: string; name: string; description?: string; owner?: string; colorToken?: string }
  | { op: "update_bounded_context"; keyOrId: string; name?: string; description?: string; owner?: string; colorToken?: string }
  | { op: "delete_bounded_context"; keyOrId: string }
  | { op: "create_trust_boundary"; key: string; name: string; securityTier: SecurityTier; description?: string; colorToken?: string }
  | { op: "update_trust_boundary"; keyOrId: string; name?: string; securityTier?: SecurityTier; description?: string; colorToken?: string }
  | { op: "delete_trust_boundary"; keyOrId: string }
  | {
      op: "create_element";
      key: string;
      name: string;
      kind: ElementKind;
      subtype?: ElementSubtype;
      customStereotype?: string;
      parentKeyOrId?: string | null;
      boundedContextKeyOrId?: string | null;
      trustBoundaryKeyOrId?: string | null;
      technology?: string;
      responsibility?: string;
      owner?: string;
      criticality?: CriticalityTier;
      tags?: string[];
      notes?: string;
    }
  | {
      op: "update_element";
      keyOrId: string;
      name?: string;
      kind?: ElementKind;
      subtype?: ElementSubtype;
      customStereotype?: string;
      parentKeyOrId?: string | null;
      boundedContextKeyOrId?: string | null;
      trustBoundaryKeyOrId?: string | null;
      technology?: string;
      responsibility?: string;
      owner?: string;
      criticality?: CriticalityTier;
      tags?: string[];
      notes?: string;
    }
  | { op: "delete_element"; keyOrId: string }
  | {
      op: "create_relationship";
      key: string;
      sourceKeyOrId: string;
      targetKeyOrId: string;
      label: string;
      communicationMode?: CommunicationMode;
      protocol?: string;
      authMechanism?: string;
      encryptionNote?: string;
      dataClassification?: DataClassification;
      latencyBudgetMs?: number | null;
      throughputNote?: string;
      notes?: string;
    }
  | {
      op: "update_relationship";
      keyOrId: string;
      label?: string;
      communicationMode?: CommunicationMode;
      protocol?: string;
      authMechanism?: string;
      encryptionNote?: string;
      dataClassification?: DataClassification;
      latencyBudgetMs?: number | null;
      throughputNote?: string;
      notes?: string;
    }
  | { op: "delete_relationship"; keyOrId: string }
  | {
      op: "create_deployment_node";
      key: string;
      name: string;
      nodeKind: DeploymentNodeKind;
      environment?: string;
      parentNodeKeyOrId?: string | null;
      technology?: string;
      trustBoundaryKeyOrId?: string | null;
      notes?: string;
    }
  | {
      op: "update_deployment_node";
      keyOrId: string;
      name?: string;
      nodeKind?: DeploymentNodeKind;
      environment?: string;
      parentNodeKeyOrId?: string | null;
      technology?: string;
      trustBoundaryKeyOrId?: string | null;
      notes?: string;
    }
  | { op: "delete_deployment_node"; keyOrId: string }
  | {
      op: "upsert_deployment_placement";
      deploymentNodeKeyOrId: string;
      elementKeyOrId: string;
      replicas?: number;
      scalingMode?: ScalingMode;
      redundancyNote?: string;
    }
  | { op: "delete_deployment_placement"; deploymentNodeKeyOrId: string; elementKeyOrId: string }
  | { op: "create_flow"; key: string; name: string; description?: string; boundedContextKeyOrId?: string | null; steps?: FlowStepInput[] }
  | { op: "update_flow"; keyOrId: string; name?: string; description?: string; boundedContextKeyOrId?: string | null }
  | { op: "replace_flow_steps"; flowKeyOrId: string; steps: FlowStepInput[] }
  | { op: "delete_flow"; keyOrId: string }
  | {
      op: "create_view";
      key: string;
      name: string;
      viewType: ViewType;
      scopeElementKeyOrId?: string | null;
      boundedContextKeyOrId?: string | null;
      flowKeyOrId?: string | null;
      includeElementKeys?: string[];
      includeDeploymentNodeKeys?: string[];
    }
  | {
      op: "update_view";
      keyOrId: string;
      name?: string;
      scopeElementKeyOrId?: string | null;
      boundedContextKeyOrId?: string | null;
      flowKeyOrId?: string | null;
      density?: ViewDensity;
      activePerspective?: string;
      includeElementKeys?: string[];
      removeElementKeys?: string[];
      includeDeploymentNodeKeys?: string[];
      removeDeploymentNodeKeys?: string[];
    }
  | { op: "delete_view"; keyOrId: string }
  | {
      op: "create_nfr";
      key: string;
      category: NfrCategory;
      title: string;
      targetMetric: string;
      priority?: NfrPriority;
      rationale?: string;
      verificationApproach?: string;
      linkedElementKeys?: string[];
    }
  | {
      op: "update_nfr";
      keyOrId: string;
      category?: NfrCategory;
      title?: string;
      targetMetric?: string;
      priority?: NfrPriority;
      rationale?: string;
      verificationApproach?: string;
      linkedElementKeys?: string[];
    }
  | { op: "delete_nfr"; keyOrId: string }
  | {
      op: "upsert_capacity_estimate";
      key: string;
      name: string;
      workloadModel?: CapacityWorkloadModel;
      inputs?: CapacityWorkloadInputs;
      dau?: number;
      requestsPerUserPerDay?: number;
      readWriteRatio?: string;
      peakMultiplier?: number;
      avgRequestKb?: number;
      avgResponseKb?: number;
      avgRecordKb?: number;
      retentionYears?: number;
      cacheHotRatio?: number;
      notes?: string;
    }
  | { op: "delete_capacity_estimate"; keyOrId: string }
  | {
      op: "create_adr";
      adrNumber?: number;
      title: string;
      status?: AdrStatus;
      context?: string;
      decision?: string;
      consequences?: string;
      supersededByAdrNumber?: number | null;
      linkedElementKeys?: string[];
    }
  | {
      op: "update_adr";
      idOrNumber: string | number;
      title?: string;
      status?: AdrStatus;
      context?: string;
      decision?: string;
      consequences?: string;
      supersededByAdrNumber?: number | null;
      linkedElementKeys?: string[];
    }
  | { op: "delete_adr"; idOrNumber: string | number }
  | { op: "update_project_profiles"; profiles: SystemProfile[] }
  | {
      op: "upsert_diagnostic_waiver";
      code: SdDiagnosticCode;
      entityType: "element" | "relationship" | "flow" | "adr" | "deployment_node";
      entityKeyOrId: string;
      rationale: string;
      adrIdOrNumber?: string | number | null;
    }
  | {
      op: "delete_diagnostic_waiver";
      code: SdDiagnosticCode;
      entityType: "element" | "relationship" | "flow" | "adr" | "deployment_node";
      entityKeyOrId: string;
    };

export interface SdDeletionPreview {
  projectId: string;
  projectName: string;
  counts: SdProjectCounts & { snapshots: number; proposals: number };
}

export interface SdExportResult {
  format: SdExportFormat;
  content: string;
  filename: string;
  scope: {
    mode: "full" | "view";
    viewId?: string;
    viewName?: string;
    elementCount: number;
    omittedCrossBoundaryRelationships: number;
  };
}

export interface SdImportPreview {
  format: SdImportFormat;
  operations: SystemDesignMutationOp[];
  summary: {
    elements: number;
    relationships: number;
    flows: number;
    nfrs: number;
    adrs: number;
  };
  skippedStatements: string[];
  warnings: string[];
}

export const SD_ARCHIVE_FORMAT = "speckit-system-design-project-archive" as const;
export const SD_ARCHIVE_VERSION = 1 as const;
export const SD_ARCHIVE_SCHEMA_VERSION = 3 as const;
export const MAX_ARCHIVE_BYTES = 20 * 1024 * 1024;

export interface SdArchiveInventory {
  boundedContexts: number;
  trustBoundaries: number;
  elements: number;
  relationships: number;
  deploymentNodes: number;
  deploymentPlacements: number;
  runtimeFlows: number;
  runtimeFlowSteps: number;
  views: number;
  viewNodes: number;
  viewFrames: number;
  viewNotes: number;
  nfrs: number;
  capacityEstimates: number;
  adrs: number;
  diagnosticWaivers: number;
  snapshots: number;
  proposals: number;
}

export interface SdArchiveProjectMeta {
  name: string;
  description: string;
  profiles: SystemProfile[];
  revision: number;
  createdAt: string;
  updatedAt: string;
}

export interface SdArchiveSnapshotRecord {
  label: string;
  revision: number;
  author: "user" | "agent";
  createdAt: string;
  updatedAt: string;
  document: Omit<CanonicalSystemDesignDocument, "projectId">;
}

export interface SdArchiveProposalRecord {
  title: string;
  rationale: string;
  source: ProposalSource;
  baseRevision: number;
  status: ProposalStatus;
  operations: SystemDesignMutationOp[];
  validation: SdProposalValidation;
  blastRadius: SdBlastRadius;
  appliedRevision: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface SdArchiveExclusions {
  aiConversationsExcluded: true;
  excludedConversationCount: number;
  reason: string;
}

export interface SdProjectArchiveV1 {
  format: typeof SD_ARCHIVE_FORMAT;
  archiveVersion: typeof SD_ARCHIVE_VERSION;
  schemaVersion: typeof SD_ARCHIVE_SCHEMA_VERSION;
  exportedAt: string;
  studioServiceVersion: string;
  inventory: SdArchiveInventory;
  project: SdArchiveProjectMeta;
  model: {
    boundedContexts: BoundedContextRecord[];
    trustBoundaries: TrustBoundaryRecord[];
    elements: ArchitectureElementRecord[];
    relationships: ArchitectureRelationshipRecord[];
    deploymentNodes: DeploymentNodeRecord[];
    deploymentPlacements: DeploymentPlacementRecord[];
    runtimeFlows: RuntimeFlowRecord[];
    nfrs: NfrRecord[];
    capacityEstimates: CapacityEstimateRecord[];
    adrs: AdrRecord[];
    diagnosticWaivers: DiagnosticWaiverRecord[];
  };
  views: ArchitectureViewDocument[];
  snapshots: SdArchiveSnapshotRecord[];
  proposals: SdArchiveProposalRecord[];
  exclusions: SdArchiveExclusions;
}

export type SdArchiveDetectedFormat = "project_archive_v1" | "legacy_json_v2" | "legacy_json_v1";

export interface SdArchiveValidationIssue {
  severity: "error" | "warning";
  code: string;
  path?: string;
  message: string;
}

export interface SdArchiveImportPreview {
  valid: boolean;
  detectedFormat: SdArchiveDetectedFormat;
  archiveVersion: number;
  exportedAt: string | null;
  project: {
    name: string;
    description: string;
    profiles: SystemProfile[];
    sourceRevision: number;
    suggestedName: string;
    hasNameCollision: boolean;
  };
  inventory: SdArchiveInventory;
  exclusions: SdArchiveExclusions;
  compatibilityNotices: string[];
  warnings: SdArchiveValidationIssue[];
  errors: SdArchiveValidationIssue[];
}

export interface SdArchiveImportedCounts {
  elements: number;
  relationships: number;
  views: number;
  snapshots: number;
  proposals: number;
}

export type SdConversationScope = ConversationScope;
export type SdConversationStatus = ConversationStatus;
export type SdProposalSource = ProposalSource;
export type SdProposalStatus = ProposalStatus;
export type SdDiagnosticSeverity = DiagnosticSeverity;
export type SdFlowStepInput = FlowStepInput;
export const MAX_SD_ARCHIVE_BYTES = MAX_ARCHIVE_BYTES;
export type SdProjectArchive = SdProjectArchiveV1;

export interface SdServerInfo {
  ok: true;
  service: string;
  version: string;
  readonly: boolean;
  projectCount: number;
  conversationCount: number;
}

export interface CreateSdConversationInput {
  title?: string;
  defaultScope?: SdConversationScope;
  agentId?: string | null;
  agentLabel?: string | null;
  gatewaySessionId?: string | null;
  harnessSessionId?: string | null;
}

export interface UpdateSdConversationInput {
  title?: string;
  defaultScope?: SdConversationScope;
  agentId?: string | null;
  agentLabel?: string | null;
  gatewaySessionId?: string | null;
  harnessSessionId?: string | null;
  status?: SdConversationStatus;
  isArchived?: boolean;
}

export type SdCanvasShareStatus = "active" | "expired" | "revoked";

export interface SdCanvasShareInfo {
  id: string;
  projectId: string;
  defaultViewId: string | null;
  defaultViewName: string | null;
  label: string | null;
  status: SdCanvasShareStatus;
  isPasswordProtected: boolean;
  token: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  expiresAt: string | null;
  revokedAt: string | null;
}

export interface CreateSdCanvasShareInput {
  label?: string | null;
  defaultViewId?: string | null;
  expiresInHours?: number | null;
  expiresAt?: string | null;
  password?: string | null;
}

export type SharedCanonicalSystemDesignDocument = CanonicalSystemDesignDocument;

export type SharedSystemDesignCanvasResponse =
  | {
      ok: true;
      access: "password_required";
      share: {
        isPasswordProtected: true;
      };
    }
  | {
      ok: true;
      access: "granted";
      share: {
        id: string;
        label: string | null;
        defaultViewId: string | null;
        expiresAt: string | null;
        isPasswordProtected: boolean;
      };
      model: SharedCanonicalSystemDesignDocument;
      diagnostics: SdDiagnostic[];
    };

export interface UnlockSdCanvasShareResponse {
  ok: true;
  sessionToken: string;
  expiresAt: string;
}
