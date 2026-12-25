import crypto from "node:crypto";
import { isValidParentKind } from "../sd-validator.service.js";
import {
  CAPACITY_WORKLOAD_MODEL_VALUES,
  COMMUNICATION_MODE_VALUES,
  DATA_CLASSIFICATION_VALUES,
  DEPLOYMENT_NODE_KIND_VALUES,
  DIAGNOSTIC_CODE_VALUES,
  ELEMENT_KIND_VALUES,
  ELEMENT_SUBTYPE_VALUES,
  MAX_ARCHIVE_BYTES,
  NFR_CATEGORY_VALUES,
  SCALING_MODE_VALUES,
  SD_ARCHIVE_FORMAT,
  SD_ARCHIVE_SCHEMA_VERSION,
  SD_ARCHIVE_VERSION,
  SECURITY_TIER_VALUES,
  SYSTEM_PROFILE_VALUES,
  type AdrRecord,
  type AdrStatus,
  type ArchitectureElementRecord,
  type ArchitectureRelationshipRecord,
  type ArchitectureViewDocument,
  type BoundedContextRecord,
  type CanonicalSystemDesignDocument,
  type CapacityEstimateRecord,
  type CapacityWorkloadModel,
  type CommunicationMode,
  type CriticalityTier,
  type DataClassification,
  type DeploymentNodeKind,
  type DeploymentNodeRecord,
  type DeploymentPlacementRecord,
  type DiagnosticWaiverRecord,
  type ElementKind,
  type ElementSubtype,
  type FlowStepType,
  type NfrCategory,
  type NfrPriority,
  type NfrRecord,
  type ProposalSource,
  type ProposalStatus,
  type RuntimeFlowRecord,
  type ScalingMode,
  type SdArchiveDetectedFormat,
  type SdArchiveExclusions,
  type SdArchiveImportPreview,
  type SdArchiveInventory,
  type SdArchiveProposalRecord,
  type SdArchiveSnapshotRecord,
  type SdArchiveValidationIssue,
  type SdDiagnosticCode,
  type SdProjectArchiveV1,
  type SecurityTier,
  type SystemDesignMutationOp,
  type SystemProfile,
  type TrustBoundaryRecord,
  type ViewDensity,
  type ViewFrameLayout,
  type ViewNodeLayout,
  type ViewNoteLayout,
  type ViewType,
} from "../sd.types.js";

const VALID_PROFILES = new Set<string>(SYSTEM_PROFILE_VALUES);
const VALID_SECURITY_TIERS = new Set<string>(SECURITY_TIER_VALUES);
const VALID_ELEMENT_KINDS = new Set<string>(ELEMENT_KIND_VALUES);
const VALID_ELEMENT_SUBTYPES = new Set<string>(ELEMENT_SUBTYPE_VALUES);
const VALID_CRITICALITIES = new Set<string>(["critical", "high", "medium", "low"]);
const VALID_COMM_MODES = new Set<string>(COMMUNICATION_MODE_VALUES);
const VALID_DATA_CLASS = new Set<string>(DATA_CLASSIFICATION_VALUES);
const VALID_DN_KINDS = new Set<string>(DEPLOYMENT_NODE_KIND_VALUES);
const VALID_SCALING_MODES = new Set<string>(SCALING_MODE_VALUES);
const VALID_FLOW_STEP_TYPES = new Set<string>(["sequential", "branch", "parallel", "async"]);
const VALID_VIEW_TYPES = new Set<string>(["context", "container", "component", "deployment", "flow", "custom"]);
const VALID_VIEW_DENSITIES = new Set<string>(["auto", "full", "compact", "minimal"]);
const VALID_NFR_CATEGORIES = new Set<string>(NFR_CATEGORY_VALUES);
const VALID_NFR_PRIORITIES = new Set<string>(["must", "should", "could"]);
const VALID_WORKLOAD_MODELS = new Set<string>(CAPACITY_WORKLOAD_MODEL_VALUES);
const VALID_ADR_STATUSES = new Set<string>(["proposed", "accepted", "deprecated", "superseded"]);
const VALID_DIAG_CODES = new Set<string>(DIAGNOSTIC_CODE_VALUES);
const VALID_WAIVER_ENTITY_TYPES = new Set<string>(["element", "relationship", "flow", "adr", "deployment_node"]);
const VALID_PROPOSAL_SOURCES = new Set<string>(["mcp_agent", "fenced_fallback", "import"]);
const VALID_PROPOSAL_STATUSES = new Set<string>(["pending", "applied", "rejected", "superseded"]);

export const AI_CONVERSATIONS_EXCLUSION_REASON =
  "AI conversations are tied to machine-local agent runtimes and start fresh in imported projects.";

function makeId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
}

function asRecord(val: unknown): Record<string, unknown> | null {
  return val && typeof val === "object" && !Array.isArray(val) ? (val as Record<string, unknown>) : null;
}

function asString(val: unknown, fallback = ""): string {
  return typeof val === "string" ? val : fallback;
}

function asNullableString(val: unknown): string | null {
  return typeof val === "string" && val.length > 0 ? val : null;
}

function asFiniteNumber(val: unknown, fallback: number): number {
  return typeof val === "number" && Number.isFinite(val) ? val : fallback;
}

function asNullableFiniteNumber(val: unknown): number | null {
  return typeof val === "number" && Number.isFinite(val) ? val : null;
}

function asBoolean(val: unknown, fallback: boolean): boolean {
  return typeof val === "boolean" ? val : fallback;
}

function asStringArray(val: unknown): string[] {
  if (!Array.isArray(val)) return [];
  return val.filter((x): x is string => typeof x === "string");
}

function clampZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return 0.9;
  return Math.min(5, Math.max(0.05, zoom));
}

export function emptyArchiveInventory(): SdArchiveInventory {
  return {
    boundedContexts: 0,
    trustBoundaries: 0,
    elements: 0,
    relationships: 0,
    deploymentNodes: 0,
    deploymentPlacements: 0,
    runtimeFlows: 0,
    runtimeFlowSteps: 0,
    views: 0,
    viewNodes: 0,
    viewFrames: 0,
    viewNotes: 0,
    nfrs: 0,
    capacityEstimates: 0,
    adrs: 0,
    diagnosticWaivers: 0,
    snapshots: 0,
    proposals: 0,
  };
}

export function computeArchiveInventory(
  model: SdProjectArchiveV1["model"],
  views: readonly ArchitectureViewDocument[],
  snapshots: readonly SdArchiveSnapshotRecord[],
  proposals: readonly SdArchiveProposalRecord[],
): SdArchiveInventory {
  let runtimeFlowSteps = 0;
  for (const fl of model.runtimeFlows) runtimeFlowSteps += fl.steps.length;

  let viewNodes = 0;
  let viewFrames = 0;
  let viewNotes = 0;
  for (const vw of views) {
    viewNodes += vw.nodes.length;
    viewFrames += vw.frames.length;
    viewNotes += vw.notes.length;
  }

  return {
    boundedContexts: model.boundedContexts.length,
    trustBoundaries: model.trustBoundaries.length,
    elements: model.elements.length,
    relationships: model.relationships.length,
    deploymentNodes: model.deploymentNodes.length,
    deploymentPlacements: model.deploymentPlacements.length,
    runtimeFlows: model.runtimeFlows.length,
    runtimeFlowSteps,
    views: views.length,
    viewNodes,
    viewFrames,
    viewNotes,
    nfrs: model.nfrs.length,
    capacityEstimates: model.capacityEstimates.length,
    adrs: model.adrs.length,
    diagnosticWaivers: model.diagnosticWaivers.length,
    snapshots: snapshots.length,
    proposals: proposals.length,
  };
}

export function buildArchiveFilename(projectName: string, projectId: string, nowIso = new Date().toISOString()): string {
  const base = (projectName || projectId)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  const datePart = nowIso.slice(0, 10).replace(/-/g, "");
  return `${base || "system-design-project"}-${datePart}.sdproj.json`;
}

function stripProjectIdFromDocument(doc: CanonicalSystemDesignDocument): Omit<CanonicalSystemDesignDocument, "projectId"> {
  const cloned = structuredClone(doc) as unknown as Record<string, unknown>;
  delete cloned.projectId;
  delete cloned.workspacePath;
  delete cloned.workspaceId;
  return cloned as unknown as Omit<CanonicalSystemDesignDocument, "projectId">;
}

export interface BuildProjectArchiveInput {
  doc: CanonicalSystemDesignDocument;
  createdAt: string;
  updatedAt: string;
  snapshots: Array<{
    label: string;
    revision: number;
    author: "user" | "agent";
    createdAt: string;
    updatedAt: string;
    document: CanonicalSystemDesignDocument;
  }>;
  proposals: Array<{
    title: string;
    rationale: string;
    source: ProposalSource;
    baseRevision: number;
    status: ProposalStatus;
    operations: SystemDesignMutationOp[];
    validation: SdArchiveProposalRecord["validation"];
    blastRadius: SdArchiveProposalRecord["blastRadius"];
    appliedRevision: number | null;
    createdAt: string;
    updatedAt: string;
  }>;
  excludedConversationCount: number;
  studioServiceVersion: string;
  nowIso?: string;
}

export function buildProjectArchive(input: BuildProjectArchiveInput): SdProjectArchiveV1 {
  const exportedAt = input.nowIso ?? new Date().toISOString();
  const doc = structuredClone(input.doc);

  const model: SdProjectArchiveV1["model"] = {
    boundedContexts: doc.boundedContexts,
    trustBoundaries: doc.trustBoundaries,
    elements: doc.elements,
    relationships: doc.relationships,
    deploymentNodes: doc.deploymentNodes,
    deploymentPlacements: doc.deploymentPlacements,
    runtimeFlows: doc.runtimeFlows,
    nfrs: doc.nfrs,
    capacityEstimates: doc.capacityEstimates,
    adrs: doc.adrs,
    diagnosticWaivers: doc.diagnosticWaivers ?? [],
  };

  const views = doc.views;

  const snapshots: SdArchiveSnapshotRecord[] = input.snapshots.map((s) => ({
    label: s.label,
    revision: s.revision,
    author: s.author,
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
    document: stripProjectIdFromDocument(s.document),
  }));

  const proposals: SdArchiveProposalRecord[] = input.proposals.map((p) => ({
    title: p.title,
    rationale: p.rationale,
    source: p.source,
    baseRevision: p.baseRevision,
    status: p.status,
    operations: structuredClone(p.operations),
    validation: structuredClone(p.validation),
    blastRadius: structuredClone(p.blastRadius),
    appliedRevision: p.appliedRevision,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
  }));

  const exclusions: SdArchiveExclusions = {
    aiConversationsExcluded: true,
    excludedConversationCount: Math.max(0, input.excludedConversationCount),
    reason: AI_CONVERSATIONS_EXCLUSION_REASON,
  };

  const inventory = computeArchiveInventory(model, views, snapshots, proposals);

  return {
    format: SD_ARCHIVE_FORMAT,
    archiveVersion: SD_ARCHIVE_VERSION,
    schemaVersion: SD_ARCHIVE_SCHEMA_VERSION,
    exportedAt,
    studioServiceVersion: input.studioServiceVersion,
    inventory,
    project: {
      name: doc.name,
      description: doc.description,
      profiles: [...new Set(doc.profiles ?? [])],
      revision: doc.revision,
      createdAt: input.createdAt,
      updatedAt: input.updatedAt,
    },
    model,
    views,
    snapshots,
    proposals,
    exclusions,
  };
}

export interface ParsedArchiveResult {
  archive: SdProjectArchiveV1 | null;
  preview: SdArchiveImportPreview;
  fatalErrorCode?: "empty_archive" | "archive_too_large" | "invalid_json" | "unsupported_archive_version" | "invalid_archive_format";
  fatalErrorDetails?: Record<string, unknown>;
}

function computeSuggestedName(baseName: string, existingNames?: ReadonlySet<string>): { suggestedName: string; hasNameCollision: boolean } {
  const clean = baseName.trim() || "Imported System Design";
  if (!existingNames || !existingNames.has(clean.toLowerCase())) {
    return { suggestedName: clean, hasNameCollision: false };
  }
  const candidate = `${clean} (Imported)`;
  if (!existingNames.has(candidate.toLowerCase())) {
    return { suggestedName: candidate.slice(0, 120), hasNameCollision: true };
  }
  for (let i = 2; i <= 99; i++) {
    const next = `${clean} (Imported ${i})`;
    if (!existingNames.has(next.toLowerCase())) {
      return { suggestedName: next.slice(0, 120), hasNameCollision: true };
    }
  }
  return { suggestedName: `${clean.slice(0, 100)} (${Date.now().toString(36)})`, hasNameCollision: true };
}

function makeFailedPreview(
  code: string,
  message: string,
  opts: { detectedFormat?: SdArchiveDetectedFormat; archiveVersion?: number } = {},
): SdArchiveImportPreview {
  return {
    valid: false,
    detectedFormat: opts.detectedFormat ?? "project_archive_v1",
    archiveVersion: opts.archiveVersion ?? SD_ARCHIVE_VERSION,
    exportedAt: null,
    project: {
      name: "",
      description: "",
      profiles: [],
      sourceRevision: 1,
      suggestedName: "Imported System Design",
      hasNameCollision: false,
    },
    inventory: emptyArchiveInventory(),
    exclusions: {
      aiConversationsExcluded: true,
      excludedConversationCount: 0,
      reason: AI_CONVERSATIONS_EXCLUSION_REASON,
    },
    compatibilityNotices: [],
    warnings: [],
    errors: [{ severity: "error", code, message }],
  };
}

function normalizeModelPayload(
  rawModel: Record<string, unknown>,
  rawViews: unknown,
  isLegacy: boolean,
  errors: SdArchiveValidationIssue[],
  warnings: SdArchiveValidationIssue[],
  nowIso: string,
): { model: SdProjectArchiveV1["model"]; views: ArchitectureViewDocument[] } {
  const checkEnum = <T extends string>(
    value: unknown,
    valid: ReadonlySet<string>,
    fallback: T,
    path: string,
    label: string,
  ): T => {
    if (typeof value === "string" && valid.has(value)) return value as T;
    if (isLegacy || value === undefined || value === null || value === "") {
      if (value !== undefined && value !== null && value !== "") {
        warnings.push({
          severity: "warning",
          code: "normalized_enum",
          path,
          message: `Unknown ${label} "${String(value)}" normalized to "${fallback}".`,
        });
      }
      return fallback;
    }
    errors.push({
      severity: "error",
      code: "invalid_enum",
      path,
      message: `Invalid ${label} "${String(value)}".`,
    });
    return fallback;
  };

  const rawBcs = Array.isArray(rawModel.boundedContexts) ? rawModel.boundedContexts : [];
  const boundedContexts: BoundedContextRecord[] = [];
  rawBcs.forEach((item, idx) => {
    const r = asRecord(item);
    if (!r) return;
    const key = asString(r.key).trim();
    const name = asString(r.name).trim();
    if (!key || !name) {
      errors.push({ severity: "error", code: "missing_required_field", path: `model.boundedContexts[${idx}]`, message: "Bounded context requires non-empty key and name." });
      return;
    }
    boundedContexts.push({
      id: asString(r.id) || `legacy_bc_${idx}_${key}`,
      key,
      name: name.slice(0, 120),
      description: asString(r.description).slice(0, 2000),
      owner: asString(r.owner).slice(0, 120),
      colorToken: asString(r.colorToken, "blue").slice(0, 32),
      createdAt: asString(r.createdAt, nowIso),
      updatedAt: asString(r.updatedAt, nowIso),
    });
  });

  const rawTbs = Array.isArray(rawModel.trustBoundaries) ? rawModel.trustBoundaries : [];
  const trustBoundaries: TrustBoundaryRecord[] = [];
  rawTbs.forEach((item, idx) => {
    const r = asRecord(item);
    if (!r) return;
    const key = asString(r.key).trim();
    const name = asString(r.name).trim();
    if (!key || !name) {
      errors.push({ severity: "error", code: "missing_required_field", path: `model.trustBoundaries[${idx}]`, message: "Trust boundary requires non-empty key and name." });
      return;
    }
    trustBoundaries.push({
      id: asString(r.id) || `legacy_tb_${idx}_${key}`,
      key,
      name: name.slice(0, 120),
      securityTier: checkEnum<SecurityTier>(r.securityTier, VALID_SECURITY_TIERS, "internal", `model.trustBoundaries[${idx}].securityTier`, "securityTier"),
      description: asString(r.description).slice(0, 2000),
      colorToken: asString(r.colorToken, "amber").slice(0, 32),
      createdAt: asString(r.createdAt, nowIso),
      updatedAt: asString(r.updatedAt, nowIso),
    });
  });

  const rawEls = Array.isArray(rawModel.elements) ? rawModel.elements : [];
  const elements: ArchitectureElementRecord[] = [];
  rawEls.forEach((item, idx) => {
    const r = asRecord(item);
    if (!r) return;
    const key = asString(r.key).trim();
    const name = asString(r.name).trim();
    if (!key || !name) {
      errors.push({ severity: "error", code: "missing_required_field", path: `model.elements[${idx}]`, message: "Element requires non-empty key and name." });
      return;
    }
    const kind = checkEnum<ElementKind>(r.kind, VALID_ELEMENT_KINDS, "container", `model.elements[${idx}].kind`, "element kind");
    const subtype = checkEnum<ElementSubtype>(r.subtype, VALID_ELEMENT_SUBTYPES, "default", `model.elements[${idx}].subtype`, "element subtype");
    const criticality = checkEnum<CriticalityTier>(r.criticality, VALID_CRITICALITIES, "medium", `model.elements[${idx}].criticality`, "criticality");
    elements.push({
      id: asString(r.id) || `legacy_el_${idx}_${key}`,
      key,
      name: name.slice(0, 120),
      kind,
      subtype,
      customStereotype: asString(r.customStereotype).trim().slice(0, 64),
      parentElementId: asNullableString(r.parentElementId),
      boundedContextId: asNullableString(r.boundedContextId),
      trustBoundaryId: asNullableString(r.trustBoundaryId),
      technology: asString(r.technology).slice(0, 200),
      responsibility: asString(r.responsibility).slice(0, 1000),
      owner: asString(r.owner).slice(0, 120),
      criticality,
      tags: asStringArray(r.tags).slice(0, 20),
      notes: asString(r.notes).slice(0, 8000),
      createdAt: asString(r.createdAt, nowIso),
      updatedAt: asString(r.updatedAt, nowIso),
    });
  });

  const rawRels = Array.isArray(rawModel.relationships) ? rawModel.relationships : [];
  const relationships: ArchitectureRelationshipRecord[] = [];
  rawRels.forEach((item, idx) => {
    const r = asRecord(item);
    if (!r) return;
    const key = asString(r.key).trim();
    const sourceElementId = asString(r.sourceElementId).trim();
    const targetElementId = asString(r.targetElementId).trim();
    const label = asString(r.label).trim() || "uses";
    if (!key || !sourceElementId || !targetElementId) {
      errors.push({ severity: "error", code: "missing_required_field", path: `model.relationships[${idx}]`, message: "Relationship requires key, sourceElementId, and targetElementId." });
      return;
    }
    relationships.push({
      id: asString(r.id) || `legacy_rel_${idx}_${key}`,
      key,
      sourceElementId,
      targetElementId,
      label: label.slice(0, 200),
      communicationMode: checkEnum<CommunicationMode>(r.communicationMode, VALID_COMM_MODES, "sync", `model.relationships[${idx}].communicationMode`, "communicationMode"),
      protocol: asString(r.protocol).slice(0, 120),
      authMechanism: asString(r.authMechanism).slice(0, 120),
      encryptionNote: asString(r.encryptionNote).slice(0, 120),
      dataClassification: checkEnum<DataClassification>(r.dataClassification, VALID_DATA_CLASS, "internal", `model.relationships[${idx}].dataClassification`, "dataClassification"),
      latencyBudgetMs: asNullableFiniteNumber(r.latencyBudgetMs),
      throughputNote: asString(r.throughputNote).slice(0, 120),
      notes: asString(r.notes).slice(0, 4000),
      createdAt: asString(r.createdAt, nowIso),
      updatedAt: asString(r.updatedAt, nowIso),
    });
  });

  const rawDns = Array.isArray(rawModel.deploymentNodes) ? rawModel.deploymentNodes : [];
  const deploymentNodes: DeploymentNodeRecord[] = [];
  rawDns.forEach((item, idx) => {
    const r = asRecord(item);
    if (!r) return;
    const key = asString(r.key).trim();
    const name = asString(r.name).trim();
    if (!key || !name) {
      errors.push({ severity: "error", code: "missing_required_field", path: `model.deploymentNodes[${idx}]`, message: "Deployment node requires key and name." });
      return;
    }
    deploymentNodes.push({
      id: asString(r.id) || `legacy_dn_${idx}_${key}`,
      key,
      parentNodeId: asNullableString(r.parentNodeId),
      name: name.slice(0, 120),
      nodeKind: checkEnum<DeploymentNodeKind>(r.nodeKind, VALID_DN_KINDS, "cluster", `model.deploymentNodes[${idx}].nodeKind`, "nodeKind"),
      environment: asString(r.environment, "production").slice(0, 64),
      technology: asString(r.technology).slice(0, 200),
      trustBoundaryId: asNullableString(r.trustBoundaryId),
      notes: asString(r.notes).slice(0, 4000),
      createdAt: asString(r.createdAt, nowIso),
      updatedAt: asString(r.updatedAt, nowIso),
    });
  });

  const rawPls = Array.isArray(rawModel.deploymentPlacements) ? rawModel.deploymentPlacements : [];
  const deploymentPlacements: DeploymentPlacementRecord[] = [];
  rawPls.forEach((item, idx) => {
    const r = asRecord(item);
    if (!r) return;
    const deploymentNodeId = asString(r.deploymentNodeId).trim();
    const elementId = asString(r.elementId).trim();
    if (!deploymentNodeId || !elementId) {
      errors.push({ severity: "error", code: "missing_required_field", path: `model.deploymentPlacements[${idx}]`, message: "Deployment placement requires deploymentNodeId and elementId." });
      return;
    }
    deploymentPlacements.push({
      id: asString(r.id) || `legacy_dp_${idx}`,
      deploymentNodeId,
      elementId,
      replicas: Math.max(0, Math.round(asFiniteNumber(r.replicas, 1))),
      scalingMode: checkEnum<ScalingMode>(r.scalingMode, VALID_SCALING_MODES, "fixed", `model.deploymentPlacements[${idx}].scalingMode`, "scalingMode"),
      redundancyNote: asString(r.redundancyNote).slice(0, 500),
      createdAt: asString(r.createdAt, nowIso),
      updatedAt: asString(r.updatedAt, nowIso),
    });
  });

  const rawFlows = Array.isArray(rawModel.runtimeFlows) ? rawModel.runtimeFlows : [];
  const runtimeFlows: RuntimeFlowRecord[] = [];
  rawFlows.forEach((item, idx) => {
    const r = asRecord(item);
    if (!r) return;
    const key = asString(r.key).trim();
    const name = asString(r.name).trim();
    if (!key || !name) {
      errors.push({ severity: "error", code: "missing_required_field", path: `model.runtimeFlows[${idx}]`, message: "Runtime flow requires key and name." });
      return;
    }
    const flowId = asString(r.id) || `legacy_flow_${idx}_${key}`;
    const rawSteps = Array.isArray(r.steps) ? r.steps : [];
    const steps = rawSteps
      .map((sItem, sIdx) => {
        const sr = asRecord(sItem);
        if (!sr) return null;
        const sourceElementId = asString(sr.sourceElementId).trim();
        const targetElementId = asString(sr.targetElementId).trim();
        if (!sourceElementId || !targetElementId) {
          errors.push({
            severity: "error",
            code: "dangling_flow_step_endpoint",
            path: `model.runtimeFlows[${idx}].steps[${sIdx}]`,
            message: `Flow "${key}" step #${sIdx + 1} is missing sourceElementId or targetElementId.`,
          });
          return null;
        }
        return {
          id: asString(sr.id) || `legacy_fstep_${idx}_${sIdx}`,
          flowId,
          stepOrder: Math.max(1, Math.round(asFiniteNumber(sr.stepOrder, sIdx + 1))),
          stepLabel: asString(sr.stepLabel).slice(0, 24),
          stepType: checkEnum<FlowStepType>(sr.stepType, VALID_FLOW_STEP_TYPES, "sequential", `model.runtimeFlows[${idx}].steps[${sIdx}].stepType`, "stepType"),
          sourceElementId,
          targetElementId,
          relationshipId: asNullableString(sr.relationshipId),
          description: asString(sr.description, "Step").slice(0, 500),
          conditionLabel: asString(sr.conditionLabel).slice(0, 200),
          payloadSummary: asString(sr.payloadSummary).slice(0, 500),
          failureModeNote: asString(sr.failureModeNote).slice(0, 500),
          createdAt: asString(sr.createdAt, nowIso),
          updatedAt: asString(sr.updatedAt, nowIso),
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    runtimeFlows.push({
      id: flowId,
      key,
      name: name.slice(0, 140),
      description: asString(r.description).slice(0, 2000),
      boundedContextId: asNullableString(r.boundedContextId),
      steps,
      createdAt: asString(r.createdAt, nowIso),
      updatedAt: asString(r.updatedAt, nowIso),
    });
  });

  const rawNfrs = Array.isArray(rawModel.nfrs) ? rawModel.nfrs : [];
  const nfrs: NfrRecord[] = [];
  rawNfrs.forEach((item, idx) => {
    const r = asRecord(item);
    if (!r) return;
    const key = asString(r.key).trim();
    const title = asString(r.title).trim();
    if (!key || !title) {
      errors.push({ severity: "error", code: "missing_required_field", path: `model.nfrs[${idx}]`, message: "NFR requires key and title." });
      return;
    }
    nfrs.push({
      id: asString(r.id) || `legacy_nfr_${idx}_${key}`,
      key,
      category: checkEnum<NfrCategory>(r.category, VALID_NFR_CATEGORIES, "availability", `model.nfrs[${idx}].category`, "NFR category"),
      title: title.slice(0, 160),
      targetMetric: asString(r.targetMetric, "TBD").slice(0, 200),
      priority: checkEnum<NfrPriority>(r.priority, VALID_NFR_PRIORITIES, "must", `model.nfrs[${idx}].priority`, "NFR priority"),
      rationale: asString(r.rationale).slice(0, 2000),
      verificationApproach: asString(r.verificationApproach).slice(0, 2000),
      linkedElementIds: asStringArray(r.linkedElementIds),
      createdAt: asString(r.createdAt, nowIso),
      updatedAt: asString(r.updatedAt, nowIso),
    });
  });

  const rawCaps = Array.isArray(rawModel.capacityEstimates) ? rawModel.capacityEstimates : [];
  const capacityEstimates: CapacityEstimateRecord[] = [];
  rawCaps.forEach((item, idx) => {
    const r = asRecord(item);
    if (!r) return;
    const key = asString(r.key).trim();
    const name = asString(r.name).trim();
    if (!key || !name) {
      errors.push({ severity: "error", code: "missing_required_field", path: `model.capacityEstimates[${idx}]`, message: "Capacity estimate requires key and name." });
      return;
    }
    const workloadModel = checkEnum<CapacityWorkloadModel>(
      r.workloadModel,
      VALID_WORKLOAD_MODELS,
      "user_traffic",
      `model.capacityEstimates[${idx}].workloadModel`,
      "workloadModel",
    );
    const inputsObj = asRecord(r.inputs) ?? {};
    const computedObj = asRecord(r.computedMetrics) ?? {};
    capacityEstimates.push({
      id: asString(r.id) || `legacy_cap_${idx}_${key}`,
      key,
      name: name.slice(0, 140),
      workloadModel,
      inputs: inputsObj as CapacityEstimateRecord["inputs"],
      computedMetrics: computedObj as CapacityEstimateRecord["computedMetrics"],
      dau: Math.max(0, Math.round(asFiniteNumber(r.dau, 0))),
      requestsPerUserPerDay: Math.max(0, asFiniteNumber(r.requestsPerUserPerDay, 1)),
      readWriteRatio: asString(r.readWriteRatio, "10:1").slice(0, 32),
      peakMultiplier: Math.max(1, asFiniteNumber(r.peakMultiplier, 3)),
      avgRequestKb: Math.max(0, asFiniteNumber(r.avgRequestKb, 2)),
      avgResponseKb: Math.max(0, asFiniteNumber(r.avgResponseKb, 10)),
      avgRecordKb: Math.max(0, asFiniteNumber(r.avgRecordKb, 4)),
      retentionYears: Math.max(0, asFiniteNumber(r.retentionYears, 5)),
      cacheHotRatio: Math.min(1, Math.max(0, asFiniteNumber(r.cacheHotRatio, 0.2))),
      computedAvgRps: asFiniteNumber(r.computedAvgRps, 0),
      computedPeakRps: asFiniteNumber(r.computedPeakRps, 0),
      computedIngressMbps: asFiniteNumber(r.computedIngressMbps, 0),
      computedEgressMbps: asFiniteNumber(r.computedEgressMbps, 0),
      computedDailyStorageGb: asFiniteNumber(r.computedDailyStorageGb, 0),
      computedTotalStorageGb: asFiniteNumber(r.computedTotalStorageGb, 0),
      computedCacheGb: asFiniteNumber(r.computedCacheGb, 0),
      notes: asString(r.notes).slice(0, 4000),
      createdAt: asString(r.createdAt, nowIso),
      updatedAt: asString(r.updatedAt, nowIso),
    });
  });

  const rawAdrs = Array.isArray(rawModel.adrs) ? rawModel.adrs : [];
  const adrs: AdrRecord[] = [];
  rawAdrs.forEach((item, idx) => {
    const r = asRecord(item);
    if (!r) return;
    const adrNumber = Math.round(asFiniteNumber(r.adrNumber, 0));
    const title = asString(r.title).trim();
    if (adrNumber < 1 || !title) {
      errors.push({ severity: "error", code: "missing_required_field", path: `model.adrs[${idx}]`, message: "ADR requires positive adrNumber and title." });
      return;
    }
    adrs.push({
      id: asString(r.id) || `legacy_adr_${adrNumber}`,
      adrNumber,
      title: title.slice(0, 180),
      status: checkEnum<AdrStatus>(r.status, VALID_ADR_STATUSES, "proposed", `model.adrs[${idx}].status`, "ADR status"),
      context: asString(r.context).slice(0, 8000),
      decision: asString(r.decision).slice(0, 8000),
      consequences: asString(r.consequences).slice(0, 8000),
      supersededByAdrId: asNullableString(r.supersededByAdrId),
      linkedElementIds: asStringArray(r.linkedElementIds),
      createdAt: asString(r.createdAt, nowIso),
      updatedAt: asString(r.updatedAt, nowIso),
    });
  });

  const rawWaivers = Array.isArray(rawModel.diagnosticWaivers) ? rawModel.diagnosticWaivers : [];
  const diagnosticWaivers: DiagnosticWaiverRecord[] = [];
  rawWaivers.forEach((item, idx) => {
    const r = asRecord(item);
    if (!r) return;
    const entityId = asString(r.entityId).trim();
    const rationale = asString(r.rationale).trim();
    if (!entityId || !rationale) return;
    const code = checkEnum<SdDiagnosticCode>(r.code, VALID_DIAG_CODES, "ORPHAN_ELEMENT", `model.diagnosticWaivers[${idx}].code`, "diagnostic code");
    const entityType = checkEnum<DiagnosticWaiverRecord["entityType"]>(
      r.entityType,
      VALID_WAIVER_ENTITY_TYPES,
      "element",
      `model.diagnosticWaivers[${idx}].entityType`,
      "waiver entityType",
    );
    diagnosticWaivers.push({
      id: asString(r.id) || `legacy_waiv_${idx}`,
      code,
      entityType,
      entityId,
      ...(typeof r.entityKey === "string" ? { entityKey: r.entityKey } : {}),
      rationale: rationale.slice(0, 2000),
      adrId: asNullableString(r.adrId),
      createdAt: asString(r.createdAt, nowIso),
      updatedAt: asString(r.updatedAt, nowIso),
    });
  });

  const rawViewList = Array.isArray(rawViews) ? rawViews : [];
  const views: ArchitectureViewDocument[] = [];
  rawViewList.forEach((item, idx) => {
    const r = asRecord(item);
    if (!r) return;
    const key = asString(r.key).trim();
    const name = asString(r.name).trim();
    if (!key || !name) {
      errors.push({ severity: "error", code: "missing_required_field", path: `views[${idx}]`, message: "View requires non-empty key and name." });
      return;
    }
    const vp = asRecord(r.viewport);
    const nodes: ViewNodeLayout[] = (Array.isArray(r.nodes) ? r.nodes : [])
      .map((nItem, nIdx) => {
        const nr = asRecord(nItem);
        if (!nr) return null;
        return {
          id: asString(nr.id) || `legacy_vnode_${idx}_${nIdx}`,
          targetKind: (nr.targetKind === "deployment_node" ? "deployment_node" : "element") as ViewNodeLayout["targetKind"],
          elementId: asNullableString(nr.elementId),
          deploymentNodeId: asNullableString(nr.deploymentNodeId),
          x: asFiniteNumber(nr.x, 0),
          y: asFiniteNumber(nr.y, 0),
          width: asNullableFiniteNumber(nr.width),
          height: asNullableFiniteNumber(nr.height),
          isCollapsed: asBoolean(nr.isCollapsed, false),
        };
      })
      .filter((x): x is ViewNodeLayout => x !== null);

    const frames: ViewFrameLayout[] = (Array.isArray(r.frames) ? r.frames : [])
      .map((fItem, fIdx) => {
        const fr = asRecord(fItem);
        if (!fr) return null;
        const frameKind =
          fr.frameKind === "trust_boundary" || fr.frameKind === "custom" ? fr.frameKind : "bounded_context";
        return {
          id: asString(fr.id) || `legacy_vframe_${idx}_${fIdx}`,
          frameKind: frameKind as ViewFrameLayout["frameKind"],
          boundedContextId: asNullableString(fr.boundedContextId),
          trustBoundaryId: asNullableString(fr.trustBoundaryId),
          label: asString(fr.label, "Group").slice(0, 140),
          colorToken: asString(fr.colorToken, "blue").slice(0, 32),
          x: asFiniteNumber(fr.x, 0),
          y: asFiniteNumber(fr.y, 0),
          width: Math.max(80, asFiniteNumber(fr.width, 360)),
          height: Math.max(60, asFiniteNumber(fr.height, 260)),
          isCollapsed: asBoolean(fr.isCollapsed, false),
        };
      })
      .filter((x): x is ViewFrameLayout => x !== null);

    const notes: ViewNoteLayout[] = (Array.isArray(r.notes) ? r.notes : [])
      .map((ntItem, ntIdx) => {
        const ntr = asRecord(ntItem);
        if (!ntr) return null;
        return {
          id: asString(ntr.id) || `legacy_vnote_${idx}_${ntIdx}`,
          text: asString(ntr.text).slice(0, 4000),
          colorToken: asString(ntr.colorToken, "amber").slice(0, 32),
          x: asFiniteNumber(ntr.x, 0),
          y: asFiniteNumber(ntr.y, 0),
          width: Math.max(80, asFiniteNumber(ntr.width, 220)),
          height: Math.max(50, asFiniteNumber(ntr.height, 110)),
        };
      })
      .filter((x): x is ViewNoteLayout => x !== null);

    views.push({
      id: asString(r.id) || `legacy_view_${idx}_${key}`,
      key,
      name: name.slice(0, 140),
      viewType: checkEnum<ViewType>(r.viewType, VALID_VIEW_TYPES, "container", `views[${idx}].viewType`, "viewType"),
      scopeElementId: asNullableString(r.scopeElementId),
      boundedContextId: asNullableString(r.boundedContextId),
      flowId: asNullableString(r.flowId),
      density: checkEnum<ViewDensity>(r.density, VALID_VIEW_DENSITIES, "auto", `views[${idx}].density`, "density"),
      activePerspective: asString(r.activePerspective, "none").slice(0, 64),
      nodeCount: nodes.length,
      isGridVisible: asBoolean(r.isGridVisible, true),
      isSnapToGrid: asBoolean(r.isSnapToGrid, true),
      viewport: {
        x: asFiniteNumber(vp?.x, 0),
        y: asFiniteNumber(vp?.y, 0),
        zoom: clampZoom(asFiniteNumber(vp?.zoom, 0.9)),
      },
      nodes,
      frames,
      notes,
      createdAt: asString(r.createdAt, nowIso),
      updatedAt: asString(r.updatedAt, nowIso),
    });
  });

  return {
    model: {
      boundedContexts,
      trustBoundaries,
      elements,
      relationships,
      deploymentNodes,
      deploymentPlacements,
      runtimeFlows,
      nfrs,
      capacityEstimates,
      adrs,
      diagnosticWaivers,
    },
    views,
  };
}

function validateIntegrity(
  model: SdProjectArchiveV1["model"],
  views: ArchitectureViewDocument[],
  errors: SdArchiveValidationIssue[],
  warnings: SdArchiveValidationIssue[],
): void {
  const checkUniqueKeys = <T extends { key: string }>(items: readonly T[], label: string) => {
    const seen = new Set<string>();
    for (const item of items) {
      if (seen.has(item.key)) {
        errors.push({
          severity: "error",
          code: "duplicate_key",
          path: label,
          message: `Duplicate ${label} key "${item.key}".`,
        });
      }
      seen.add(item.key);
    }
  };

  checkUniqueKeys(model.boundedContexts, "boundedContext");
  checkUniqueKeys(model.trustBoundaries, "trustBoundary");
  checkUniqueKeys(model.elements, "element");
  checkUniqueKeys(model.relationships, "relationship");
  checkUniqueKeys(model.deploymentNodes, "deploymentNode");
  checkUniqueKeys(model.runtimeFlows, "runtimeFlow");
  checkUniqueKeys(views, "view");
  checkUniqueKeys(model.nfrs, "nfr");
  checkUniqueKeys(model.capacityEstimates, "capacityEstimate");

  const adrNumbers = new Set<number>();
  for (const a of model.adrs) {
    if (adrNumbers.has(a.adrNumber)) {
      errors.push({
        severity: "error",
        code: "duplicate_key",
        path: "model.adrs",
        message: `Duplicate ADR number ${a.adrNumber}.`,
      });
    }
    adrNumbers.add(a.adrNumber);
  }

  const bcIds = new Set(model.boundedContexts.map((b) => b.id));
  const tbIds = new Set(model.trustBoundaries.map((t) => t.id));
  const elById = new Map(model.elements.map((e) => [e.id, e]));
  const relIds = new Set(model.relationships.map((r) => r.id));
  const dnById = new Map(model.deploymentNodes.map((n) => [n.id, n]));
  const flowIds = new Set(model.runtimeFlows.map((f) => f.id));
  const adrIds = new Set(model.adrs.map((a) => a.id));

  // Validate element hierarchy (dangling parent, cycles, C4 inversions)
  for (const el of model.elements) {
    if (el.parentElementId) {
      const parent = elById.get(el.parentElementId);
      if (!parent) {
        errors.push({
          severity: "error",
          code: "dangling_parent_reference",
          path: `model.elements.${el.key}.parentElementId`,
          message: `Element "${el.key}" references nonexistent parent "${el.parentElementId}".`,
        });
      } else {
        if (!isValidParentKind(el.kind, parent.kind)) {
          errors.push({
            severity: "error",
            code: "invalid_element_hierarchy",
            path: `model.elements.${el.key}.parentElementId`,
            message: `Element "${el.key}" (${el.kind}) cannot be nested inside "${parent.key}" (${parent.kind}).`,
          });
        }
        // Cycle detection
        const visited = new Set<string>([el.id]);
        let cursor: string | null = parent.id;
        while (cursor) {
          if (visited.has(cursor)) {
            errors.push({
              severity: "error",
              code: "circular_element_hierarchy",
              path: `model.elements.${el.key}.parentElementId`,
              message: `Circular parent containment detected involving element "${el.key}".`,
            });
            break;
          }
          visited.add(cursor);
          cursor = elById.get(cursor)?.parentElementId ?? null;
        }
      }
    }
    if (el.boundedContextId && !bcIds.has(el.boundedContextId)) {
      warnings.push({
        severity: "warning",
        code: "missing_optional_reference",
        path: `model.elements.${el.key}.boundedContextId`,
        message: `Element "${el.key}" referenced missing bounded context; cleared.`,
      });
      el.boundedContextId = null;
    }
    if (el.trustBoundaryId && !tbIds.has(el.trustBoundaryId)) {
      warnings.push({
        severity: "warning",
        code: "missing_optional_reference",
        path: `model.elements.${el.key}.trustBoundaryId`,
        message: `Element "${el.key}" referenced missing trust boundary; cleared.`,
      });
      el.trustBoundaryId = null;
    }
  }

  // Validate relationships (required endpoints)
  for (const rel of model.relationships) {
    if (!elById.has(rel.sourceElementId) || !elById.has(rel.targetElementId)) {
      errors.push({
        severity: "error",
        code: "dangling_relationship_endpoint",
        path: `model.relationships.${rel.key}`,
        message: `Relationship "${rel.key}" references a nonexistent source or target element.`,
      });
    }
  }

  // Validate deployment node hierarchy (dangling parent + cycles)
  for (const dn of model.deploymentNodes) {
    if (dn.parentNodeId) {
      if (!dnById.has(dn.parentNodeId)) {
        errors.push({
          severity: "error",
          code: "dangling_parent_reference",
          path: `model.deploymentNodes.${dn.key}.parentNodeId`,
          message: `Deployment node "${dn.key}" references nonexistent parent "${dn.parentNodeId}".`,
        });
      } else {
        const visited = new Set<string>([dn.id]);
        let cursor: string | null = dn.parentNodeId;
        while (cursor) {
          if (visited.has(cursor)) {
            errors.push({
              severity: "error",
              code: "circular_deployment_hierarchy",
              path: `model.deploymentNodes.${dn.key}.parentNodeId`,
              message: `Circular parent nesting detected involving deployment node "${dn.key}".`,
            });
            break;
          }
          visited.add(cursor);
          cursor = dnById.get(cursor)?.parentNodeId ?? null;
        }
      }
    }
    if (dn.trustBoundaryId && !tbIds.has(dn.trustBoundaryId)) {
      warnings.push({
        severity: "warning",
        code: "missing_optional_reference",
        path: `model.deploymentNodes.${dn.key}.trustBoundaryId`,
        message: `Deployment node "${dn.key}" referenced missing trust boundary; cleared.`,
      });
      dn.trustBoundaryId = null;
    }
  }

  // Validate deployment placements (required endpoints + uniqueness)
  const placementPairs = new Set<string>();
  for (const pl of model.deploymentPlacements) {
    if (!dnById.has(pl.deploymentNodeId) || !elById.has(pl.elementId)) {
      errors.push({
        severity: "error",
        code: "dangling_deployment_placement",
        path: "model.deploymentPlacements",
        message: `Deployment placement references nonexistent deployment node or element.`,
      });
    }
    const pairKey = `${pl.deploymentNodeId}::${pl.elementId}`;
    if (placementPairs.has(pairKey)) {
      errors.push({
        severity: "error",
        code: "duplicate_key",
        path: "model.deploymentPlacements",
        message: `Duplicate deployment placement for node "${pl.deploymentNodeId}" and element "${pl.elementId}".`,
      });
    }
    placementPairs.add(pairKey);
  }

  // Validate runtime flows & steps
  for (const fl of model.runtimeFlows) {
    if (fl.boundedContextId && !bcIds.has(fl.boundedContextId)) {
      warnings.push({
        severity: "warning",
        code: "missing_optional_reference",
        path: `model.runtimeFlows.${fl.key}.boundedContextId`,
        message: `Flow "${fl.key}" referenced missing bounded context; cleared.`,
      });
      fl.boundedContextId = null;
    }
    for (const s of fl.steps) {
      if (!elById.has(s.sourceElementId) || !elById.has(s.targetElementId)) {
        errors.push({
          severity: "error",
          code: "dangling_flow_step_endpoint",
          path: `model.runtimeFlows.${fl.key}.steps`,
          message: `Flow "${fl.key}" step #${s.stepOrder} references a nonexistent source or target element.`,
        });
      }
      if (s.relationshipId && !relIds.has(s.relationshipId)) {
        warnings.push({
          severity: "warning",
          code: "missing_optional_reference",
          path: `model.runtimeFlows.${fl.key}.steps`,
          message: `Flow "${fl.key}" step #${s.stepOrder} referenced missing relationship; cleared.`,
        });
        s.relationshipId = null;
      }
    }
  }

  // Validate NFR & ADR optional links
  for (const nfr of model.nfrs) {
    const validLinks = nfr.linkedElementIds.filter((id) => elById.has(id));
    if (validLinks.length !== nfr.linkedElementIds.length) {
      warnings.push({
        severity: "warning",
        code: "missing_optional_reference",
        path: `model.nfrs.${nfr.key}.linkedElementIds`,
        message: `NFR "${nfr.key}" had dangling linked element reference(s); dropped.`,
      });
      nfr.linkedElementIds = validLinks;
    }
  }
  for (const adr of model.adrs) {
    if (adr.supersededByAdrId && !adrIds.has(adr.supersededByAdrId)) {
      warnings.push({
        severity: "warning",
        code: "missing_optional_reference",
        path: `model.adrs.ADR-${adr.adrNumber}.supersededByAdrId`,
        message: `ADR-${adr.adrNumber} referenced missing superseding ADR; cleared.`,
      });
      adr.supersededByAdrId = null;
    }
    const validLinks = adr.linkedElementIds.filter((id) => elById.has(id));
    if (validLinks.length !== adr.linkedElementIds.length) {
      warnings.push({
        severity: "warning",
        code: "missing_optional_reference",
        path: `model.adrs.ADR-${adr.adrNumber}.linkedElementIds`,
        message: `ADR-${adr.adrNumber} had dangling linked element reference(s); dropped.`,
      });
      adr.linkedElementIds = validLinks;
    }
  }

  // Validate diagnostic waivers (uniqueness + entity lookup)
  const waiverKeys = new Set<string>();
  const keptWaivers: DiagnosticWaiverRecord[] = [];
  for (const w of model.diagnosticWaivers) {
    const targetExists =
      (w.entityType === "element" && elById.has(w.entityId)) ||
      (w.entityType === "relationship" && relIds.has(w.entityId)) ||
      (w.entityType === "flow" && flowIds.has(w.entityId)) ||
      (w.entityType === "deployment_node" && dnById.has(w.entityId)) ||
      (w.entityType === "adr" && adrIds.has(w.entityId));
    if (!targetExists) {
      warnings.push({
        severity: "warning",
        code: "missing_optional_reference",
        path: "model.diagnosticWaivers",
        message: `Diagnostic waiver for ${w.code} (${w.entityType}) targeted a missing entity; dropped.`,
      });
      continue;
    }
    const wKey = `${w.code}::${w.entityType}::${w.entityId}`;
    if (waiverKeys.has(wKey)) {
      errors.push({
        severity: "error",
        code: "duplicate_key",
        path: "model.diagnosticWaivers",
        message: `Duplicate diagnostic waiver for ${w.code} on ${w.entityType} "${w.entityId}".`,
      });
      continue;
    }
    waiverKeys.add(wKey);
    if (w.adrId && !adrIds.has(w.adrId)) {
      warnings.push({
        severity: "warning",
        code: "missing_optional_reference",
        path: "model.diagnosticWaivers",
        message: `Diagnostic waiver for ${w.code} referenced missing ADR; cleared ADR link.`,
      });
      w.adrId = null;
    }
    keptWaivers.push(w);
  }
  model.diagnosticWaivers = keptWaivers;

  // Validate views (gracefully null missing optional refs / drop missing node refs with warnings)
  for (const vw of views) {
    if (vw.scopeElementId && !elById.has(vw.scopeElementId)) {
      warnings.push({
        severity: "warning",
        code: "missing_optional_reference",
        path: `views.${vw.key}.scopeElementId`,
        message: `View "${vw.key}" referenced missing scope element; cleared.`,
      });
      vw.scopeElementId = null;
    }
    if (vw.boundedContextId && !bcIds.has(vw.boundedContextId)) {
      warnings.push({
        severity: "warning",
        code: "missing_optional_reference",
        path: `views.${vw.key}.boundedContextId`,
        message: `View "${vw.key}" referenced missing bounded context; cleared.`,
      });
      vw.boundedContextId = null;
    }
    if (vw.flowId && !flowIds.has(vw.flowId)) {
      warnings.push({
        severity: "warning",
        code: "missing_optional_reference",
        path: `views.${vw.key}.flowId`,
        message: `View "${vw.key}" referenced missing runtime flow; cleared.`,
      });
      vw.flowId = null;
    }

    const seenElNodes = new Set<string>();
    const seenDnNodes = new Set<string>();
    const keptNodes: ViewNodeLayout[] = [];
    for (const n of vw.nodes) {
      if (n.targetKind === "deployment_node") {
        if (!n.deploymentNodeId || !dnById.has(n.deploymentNodeId)) {
          warnings.push({
            severity: "warning",
            code: "missing_optional_reference",
            path: `views.${vw.key}.nodes`,
            message: `View "${vw.key}" had a node targeting a missing deployment node; dropped.`,
          });
          continue;
        }
        if (seenDnNodes.has(n.deploymentNodeId)) continue;
        seenDnNodes.add(n.deploymentNodeId);
        keptNodes.push({ ...n, elementId: null });
      } else {
        if (!n.elementId || !elById.has(n.elementId)) {
          warnings.push({
            severity: "warning",
            code: "missing_optional_reference",
            path: `views.${vw.key}.nodes`,
            message: `View "${vw.key}" had a node targeting a missing element; dropped.`,
          });
          continue;
        }
        if (seenElNodes.has(n.elementId)) continue;
        seenElNodes.add(n.elementId);
        keptNodes.push({ ...n, deploymentNodeId: null });
      }
    }
    vw.nodes = keptNodes;
    vw.nodeCount = keptNodes.length;

    for (const f of vw.frames) {
      if (f.boundedContextId && !bcIds.has(f.boundedContextId)) {
        warnings.push({
          severity: "warning",
          code: "missing_optional_reference",
          path: `views.${vw.key}.frames`,
          message: `Frame "${f.label}" in view "${vw.key}" referenced missing bounded context; cleared.`,
        });
        f.boundedContextId = null;
      }
      if (f.trustBoundaryId && !tbIds.has(f.trustBoundaryId)) {
        warnings.push({
          severity: "warning",
          code: "missing_optional_reference",
          path: `views.${vw.key}.frames`,
          message: `Frame "${f.label}" in view "${vw.key}" referenced missing trust boundary; cleared.`,
        });
        f.trustBoundaryId = null;
      }
    }
  }
}

export function parseAndValidateArchive(
  rawContent: string,
  opts: { existingProjectNames?: ReadonlySet<string>; nameOverride?: string; nowIso?: string } = {},
): ParsedArchiveResult {
  const nowIso = opts.nowIso ?? new Date().toISOString();
  const byteLength = Buffer.byteLength(rawContent, "utf8");
  if (byteLength > MAX_ARCHIVE_BYTES) {
    const maxMb = Math.round(MAX_ARCHIVE_BYTES / (1024 * 1024));
    return {
      archive: null,
      preview: makeFailedPreview(
        "archive_too_large",
        `Archive exceeds maximum allowed size of ${maxMb} MiB (${(byteLength / (1024 * 1024)).toFixed(1)} MiB received).`,
      ),
      fatalErrorCode: "archive_too_large",
      fatalErrorDetails: { maxBytes: MAX_ARCHIVE_BYTES, actualBytes: byteLength },
    };
  }
  if (byteLength === 0 || !rawContent.trim()) {
    return {
      archive: null,
      preview: makeFailedPreview("empty_archive", "Archive content is empty."),
      fatalErrorCode: "empty_archive",
    };
  }

  let parsedUnknown: unknown;
  try {
    parsedUnknown = JSON.parse(rawContent) as unknown;
  } catch (err) {
    return {
      archive: null,
      preview: makeFailedPreview(
        "invalid_json",
        `Invalid JSON syntax: ${err instanceof Error ? err.message : "Unable to parse JSON."}`,
      ),
      fatalErrorCode: "invalid_json",
    };
  }

  const root = asRecord(parsedUnknown);
  if (!root) {
    return {
      archive: null,
      preview: makeFailedPreview("invalid_archive_format", "Archive root must be a JSON object."),
      fatalErrorCode: "invalid_archive_format",
    };
  }

  const errors: SdArchiveValidationIssue[] = [];
  const warnings: SdArchiveValidationIssue[] = [];
  const compatibilityNotices: string[] = [];

  let detectedFormat: SdArchiveDetectedFormat;
  let archiveVersion: number = SD_ARCHIVE_VERSION;
  let exportedAt: string | null = null;
  let studioServiceVersion = "unknown";
  let projectMeta: SdProjectArchiveV1["project"];
  let rawModelObj: Record<string, unknown>;
  let rawViews: unknown;
  let rawSnapshots: unknown[] = [];
  let rawProposals: unknown[] = [];
  let exclusions: SdArchiveExclusions = {
    aiConversationsExcluded: true,
    excludedConversationCount: 0,
    reason: AI_CONVERSATIONS_EXCLUSION_REASON,
  };

  if (root.format === SD_ARCHIVE_FORMAT) {
    const rawVersion = root.archiveVersion;
    if (typeof rawVersion !== "number" || !Number.isInteger(rawVersion) || rawVersion < 1) {
      return {
        archive: null,
        preview: makeFailedPreview(
          "invalid_archive_format",
          `Invalid archiveVersion "${String(rawVersion)}". Expected integer version 1.`,
        ),
        fatalErrorCode: "invalid_archive_format",
      };
    }
    if (rawVersion > SD_ARCHIVE_VERSION) {
      return {
        archive: null,
        preview: makeFailedPreview(
          "unsupported_archive_version",
          `Unsupported archive version ${rawVersion}. This Studio instance supports up to archive version ${SD_ARCHIVE_VERSION}.`,
          { detectedFormat: "project_archive_v1", archiveVersion: rawVersion },
        ),
        fatalErrorCode: "unsupported_archive_version",
        fatalErrorDetails: { archiveVersion: rawVersion, maxSupportedVersion: SD_ARCHIVE_VERSION },
      };
    }

    detectedFormat = "project_archive_v1";
    archiveVersion = rawVersion;
    exportedAt = asNullableString(root.exportedAt);
    studioServiceVersion = asString(root.studioServiceVersion, "unknown");

    const projObj = asRecord(root.project);
    const modelObj = asRecord(root.model);
    if (!projObj || !modelObj) {
      return {
        archive: null,
        preview: makeFailedPreview("invalid_archive_format", "Archive is missing required 'project' or 'model' sections."),
        fatalErrorCode: "invalid_archive_format",
      };
    }

    const rawProfiles = asStringArray(projObj.profiles).filter((p): p is SystemProfile => VALID_PROFILES.has(p));
    projectMeta = {
      name: asString(projObj.name, "Imported System Design").trim().slice(0, 120) || "Imported System Design",
      description: asString(projObj.description).slice(0, 4000),
      profiles: [...new Set(rawProfiles)],
      revision: Math.max(1, Math.round(asFiniteNumber(projObj.revision, 1))),
      createdAt: asString(projObj.createdAt, nowIso),
      updatedAt: asString(projObj.updatedAt, nowIso),
    };
    rawModelObj = modelObj;
    rawViews = root.views;
    rawSnapshots = Array.isArray(root.snapshots) ? root.snapshots : [];
    rawProposals = Array.isArray(root.proposals) ? root.proposals : [];

    const rawExcl = asRecord(root.exclusions);
    if (rawExcl) {
      exclusions = {
        aiConversationsExcluded: true,
        excludedConversationCount: Math.max(0, Math.round(asFiniteNumber(rawExcl.excludedConversationCount, 0))),
        reason: asString(rawExcl.reason, AI_CONVERSATIONS_EXCLUSION_REASON),
      };
    }
  } else if (
    Array.isArray(root.elements) ||
    Array.isArray(root.views) ||
    Array.isArray(root.boundedContexts) ||
    root.schemaVersion === 2
  ) {
    detectedFormat = root.schemaVersion === 2 ? "legacy_json_v2" : "legacy_json_v1";
    archiveVersion = 0;
    compatibilityNotices.push(
      `Legacy System Design JSON format (${detectedFormat === "legacy_json_v2" ? "schema v2" : "v1"}) detected; automatically normalized into full Portable Project Archive format.`,
    );
    const rawProfiles = asStringArray(root.profiles).filter((p): p is SystemProfile => VALID_PROFILES.has(p));
    projectMeta = {
      name: asString(root.name, asString(root.projectId, "Imported System Design")).trim().slice(0, 120) || "Imported System Design",
      description: asString(root.description).slice(0, 4000),
      profiles: [...new Set(rawProfiles)],
      revision: Math.max(1, Math.round(asFiniteNumber(root.revision, 1))),
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    rawModelObj = root;
    rawViews = root.views;
  } else {
    return {
      archive: null,
      preview: makeFailedPreview(
        "invalid_archive_format",
        "Unrecognized file format. Expected a Spec Kit System Design Portable Project Archive (.sdproj.json) or legacy System Design JSON export.",
      ),
      fatalErrorCode: "invalid_archive_format",
    };
  }

  const isLegacy = detectedFormat !== "project_archive_v1";
  const { model, views } = normalizeModelPayload(rawModelObj, rawViews, isLegacy, errors, warnings, nowIso);
  validateIntegrity(model, views, errors, warnings);

  // Normalize snapshots (each snapshot's document is normalized defensively)
  const snapshots: SdArchiveSnapshotRecord[] = [];
  rawSnapshots.forEach((item, idx) => {
    const sr = asRecord(item);
    const docObj = asRecord(sr?.document);
    if (!sr || !docObj) {
      warnings.push({
        severity: "warning",
        code: "skipped_snapshot",
        path: `snapshots[${idx}]`,
        message: `Skipped malformed snapshot entry #${idx + 1}.`,
      });
      return;
    }
    const snapErrors: SdArchiveValidationIssue[] = [];
    const snapWarnings: SdArchiveValidationIssue[] = [];
    const normalizedSnap = normalizeModelPayload(docObj, docObj.views, true, snapErrors, snapWarnings, nowIso);
    const snapProfiles = asStringArray(docObj.profiles).filter((p): p is SystemProfile => VALID_PROFILES.has(p));
    snapshots.push({
      label: asString(sr.label, `Snapshot #${idx + 1}`).slice(0, 140),
      revision: Math.max(1, Math.round(asFiniteNumber(sr.revision, 1))),
      author: sr.author === "agent" ? "agent" : "user",
      createdAt: asString(sr.createdAt, nowIso),
      updatedAt: asString(sr.updatedAt, nowIso),
      document: {
        name: asString(docObj.name, projectMeta.name).slice(0, 120),
        description: asString(docObj.description, projectMeta.description).slice(0, 4000),
        profiles: [...new Set(snapProfiles)],
        revision: Math.max(1, Math.round(asFiniteNumber(docObj.revision, asFiniteNumber(sr.revision, 1)))),
        ...normalizedSnap.model,
        views: normalizedSnap.views,
      },
    });
  });

  // Normalize historical proposals (strictly portable, never carrying conversationId/sessionId)
  const proposals: SdArchiveProposalRecord[] = [];
  rawProposals.forEach((item, idx) => {
    const pr = asRecord(item);
    if (!pr || !asString(pr.title).trim()) {
      warnings.push({
        severity: "warning",
        code: "skipped_proposal",
        path: `proposals[${idx}]`,
        message: `Skipped malformed proposal entry #${idx + 1}.`,
      });
      return;
    }
    const source: ProposalSource = VALID_PROPOSAL_SOURCES.has(asString(pr.source))
      ? (pr.source as ProposalSource)
      : "import";
    const status: ProposalStatus = VALID_PROPOSAL_STATUSES.has(asString(pr.status))
      ? (pr.status as ProposalStatus)
      : "pending";
    const validationObj = asRecord(pr.validation);
    const blastObj = asRecord(pr.blastRadius);
    proposals.push({
      title: asString(pr.title).trim().slice(0, 160),
      rationale: asString(pr.rationale).slice(0, 4000),
      source,
      baseRevision: Math.max(1, Math.round(asFiniteNumber(pr.baseRevision, 1))),
      status,
      operations: Array.isArray(pr.operations) ? (pr.operations as SystemDesignMutationOp[]) : [],
      validation: (validationObj as unknown as SdArchiveProposalRecord["validation"]) ?? {
        valid: true,
        errors: [],
        warnings: [],
        postApplyDiagnosticsSummary: { errors: 0, warnings: 0, waived: 0 },
        diagnosticsDelta: { errorsDelta: 0, warningsDelta: 0 },
      },
      blastRadius: (blastObj as unknown as SdArchiveProposalRecord["blastRadius"]) ?? {
        isDestructive: false,
        affectedElementKeys: [],
        affectedRelationshipKeys: [],
        affectedViewKeys: [],
        affectedFlowKeys: [],
        affectedDeploymentNodeKeys: [],
        affectedNfrKeys: [],
        affectedAdrNumbers: [],
        summary: "",
      },
      appliedRevision: asNullableFiniteNumber(pr.appliedRevision),
      createdAt: asString(pr.createdAt, nowIso),
      updatedAt: asString(pr.updatedAt, nowIso),
    });
  });

  const inventory = computeArchiveInventory(model, views, snapshots, proposals);
  const effectiveBaseName = opts.nameOverride?.trim() || projectMeta.name;
  const { suggestedName, hasNameCollision } = computeSuggestedName(effectiveBaseName, opts.existingProjectNames);

  const normalizedArchive: SdProjectArchiveV1 = {
    format: SD_ARCHIVE_FORMAT,
    archiveVersion: SD_ARCHIVE_VERSION,
    schemaVersion: SD_ARCHIVE_SCHEMA_VERSION,
    exportedAt: exportedAt ?? nowIso,
    studioServiceVersion,
    inventory,
    project: projectMeta,
    model,
    views,
    snapshots,
    proposals,
    exclusions,
  };

  const preview: SdArchiveImportPreview = {
    valid: errors.length === 0,
    detectedFormat,
    archiveVersion,
    exportedAt,
    project: {
      name: projectMeta.name,
      description: projectMeta.description,
      profiles: projectMeta.profiles,
      sourceRevision: projectMeta.revision,
      suggestedName,
      hasNameCollision,
    },
    inventory,
    exclusions,
    compatibilityNotices,
    warnings,
    errors,
  };

  return {
    archive: errors.length === 0 ? normalizedArchive : null,
    preview,
  };
}

function remapDocumentWithMap(
  doc: Omit<CanonicalSystemDesignDocument, "projectId">,
  targetProjectId: string,
  targetName: string,
  targetRevision: number,
  sharedIdMap: Map<string, string>,
  preserveTimestamps: boolean,
  nowIso: string,
): CanonicalSystemDesignDocument {
  const localMap = new Map<string, string>(sharedIdMap);
  const mapId = (oldId: string | null | undefined, prefix: string): string | null => {
    if (!oldId) return null;
    let mapped = localMap.get(oldId);
    if (!mapped) {
      mapped = makeId(prefix);
      localMap.set(oldId, mapped);
    }
    return mapped;
  };

  for (const bc of doc.boundedContexts) mapId(bc.id, "bc");
  for (const tb of doc.trustBoundaries) mapId(tb.id, "tb");
  for (const el of doc.elements) mapId(el.id, "el");
  for (const rel of doc.relationships) mapId(rel.id, "rel");
  for (const dn of doc.deploymentNodes) mapId(dn.id, "dn");
  for (const fl of doc.runtimeFlows) mapId(fl.id, "flow");
  for (const vw of doc.views) mapId(vw.id, "view");
  for (const nfr of doc.nfrs) mapId(nfr.id, "nfr");
  for (const adr of doc.adrs) mapId(adr.id, "adr");

  const ts = (orig: string | undefined) => (preserveTimestamps && orig ? orig : nowIso);

  return {
    projectId: targetProjectId,
    name: targetName,
    description: doc.description,
    profiles: [...new Set(doc.profiles ?? [])],
    revision: targetRevision,
    boundedContexts: doc.boundedContexts.map((b) => ({
      ...b,
      id: mapId(b.id, "bc")!,
      createdAt: ts(b.createdAt),
      updatedAt: ts(b.updatedAt),
    })),
    trustBoundaries: doc.trustBoundaries.map((t) => ({
      ...t,
      id: mapId(t.id, "tb")!,
      createdAt: ts(t.createdAt),
      updatedAt: ts(t.updatedAt),
    })),
    elements: doc.elements.map((e) => ({
      ...e,
      id: mapId(e.id, "el")!,
      parentElementId: mapId(e.parentElementId, "el"),
      boundedContextId: mapId(e.boundedContextId, "bc"),
      trustBoundaryId: mapId(e.trustBoundaryId, "tb"),
      tags: [...(e.tags ?? [])],
      createdAt: ts(e.createdAt),
      updatedAt: ts(e.updatedAt),
    })),
    relationships: doc.relationships.map((r) => ({
      ...r,
      id: mapId(r.id, "rel")!,
      sourceElementId: mapId(r.sourceElementId, "el")!,
      targetElementId: mapId(r.targetElementId, "el")!,
      createdAt: ts(r.createdAt),
      updatedAt: ts(r.updatedAt),
    })),
    deploymentNodes: doc.deploymentNodes.map((n) => ({
      ...n,
      id: mapId(n.id, "dn")!,
      parentNodeId: mapId(n.parentNodeId, "dn"),
      trustBoundaryId: mapId(n.trustBoundaryId, "tb"),
      createdAt: ts(n.createdAt),
      updatedAt: ts(n.updatedAt),
    })),
    deploymentPlacements: doc.deploymentPlacements.map((p) => ({
      ...p,
      id: makeId("dp"),
      deploymentNodeId: mapId(p.deploymentNodeId, "dn")!,
      elementId: mapId(p.elementId, "el")!,
      createdAt: ts(p.createdAt),
      updatedAt: ts(p.updatedAt),
    })),
    runtimeFlows: doc.runtimeFlows.map((f) => {
      const nextFlowId = mapId(f.id, "flow")!;
      return {
        ...f,
        id: nextFlowId,
        boundedContextId: mapId(f.boundedContextId, "bc"),
        steps: f.steps.map((s) => ({
          ...s,
          id: makeId("fstep"),
          flowId: nextFlowId,
          sourceElementId: mapId(s.sourceElementId, "el")!,
          targetElementId: mapId(s.targetElementId, "el")!,
          relationshipId: mapId(s.relationshipId, "rel"),
          createdAt: ts(s.createdAt),
          updatedAt: ts(s.updatedAt),
        })),
        createdAt: ts(f.createdAt),
        updatedAt: ts(f.updatedAt),
      };
    }),
    nfrs: doc.nfrs.map((n) => ({
      ...n,
      id: mapId(n.id, "nfr")!,
      linkedElementIds: n.linkedElementIds.map((id) => mapId(id, "el")!),
      createdAt: ts(n.createdAt),
      updatedAt: ts(n.updatedAt),
    })),
    capacityEstimates: doc.capacityEstimates.map((c) => ({
      ...c,
      id: makeId("cap"),
      inputs: structuredClone(c.inputs ?? {}),
      computedMetrics: structuredClone(c.computedMetrics ?? {}),
      createdAt: ts(c.createdAt),
      updatedAt: ts(c.updatedAt),
    })),
    adrs: doc.adrs.map((a) => ({
      ...a,
      id: mapId(a.id, "adr")!,
      supersededByAdrId: mapId(a.supersededByAdrId, "adr"),
      linkedElementIds: a.linkedElementIds.map((id) => mapId(id, "el")!),
      createdAt: ts(a.createdAt),
      updatedAt: ts(a.updatedAt),
    })),
    diagnosticWaivers: (doc.diagnosticWaivers ?? []).map((w) => {
      const prefix =
        w.entityType === "element"
          ? "el"
          : w.entityType === "relationship"
            ? "rel"
            : w.entityType === "flow"
              ? "flow"
              : w.entityType === "deployment_node"
                ? "dn"
                : "adr";
      return {
        ...w,
        id: makeId("waiv"),
        entityId: mapId(w.entityId, prefix)!,
        adrId: mapId(w.adrId, "adr"),
        createdAt: ts(w.createdAt),
        updatedAt: ts(w.updatedAt),
      };
    }),
    views: doc.views.map((v) => ({
      ...v,
      id: mapId(v.id, "view")!,
      scopeElementId: mapId(v.scopeElementId, "el"),
      boundedContextId: mapId(v.boundedContextId, "bc"),
      flowId: mapId(v.flowId, "flow"),
      viewport: { ...v.viewport },
      nodes: v.nodes.map((n) => ({
        ...n,
        id: makeId("vnode"),
        elementId: mapId(n.elementId, "el"),
        deploymentNodeId: mapId(n.deploymentNodeId, "dn"),
      })),
      frames: v.frames.map((f) => ({
        ...f,
        id: makeId("vframe"),
        boundedContextId: mapId(f.boundedContextId, "bc"),
        trustBoundaryId: mapId(f.trustBoundaryId, "tb"),
      })),
      notes: v.notes.map((nt) => ({ ...nt, id: makeId("vnote") })),
      createdAt: ts(v.createdAt),
      updatedAt: ts(v.updatedAt),
    })),
  };
}

function remapProposalOperations(
  ops: readonly SystemDesignMutationOp[],
  idMap: ReadonlyMap<string, string>,
): SystemDesignMutationOp[] {
  const remapVal = (v: unknown): unknown => {
    if (typeof v === "string") return idMap.get(v) ?? v;
    if (Array.isArray(v)) return v.map(remapVal);
    if (v && typeof v === "object") {
      const out: Record<string, unknown> = {};
      for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
        out[k] = remapVal(val);
      }
      return out;
    }
    return v;
  };
  return ops.map((op) => remapVal(op) as SystemDesignMutationOp);
}

export interface RemappedArchivePayload {
  document: CanonicalSystemDesignDocument;
  snapshots: Array<{
    id: string;
    revision: number;
    label: string;
    author: "user" | "agent";
    document: CanonicalSystemDesignDocument;
    createdAt: string;
    updatedAt: string;
  }>;
  proposals: Array<{
    id: string;
    title: string;
    rationale: string;
    source: ProposalSource;
    baseRevision: number;
    status: ProposalStatus;
    operations: SystemDesignMutationOp[];
    validation: SdArchiveProposalRecord["validation"];
    blastRadius: SdArchiveProposalRecord["blastRadius"];
    appliedRevision: number | null;
    createdAt: string;
    updatedAt: string;
  }>;
}

export function remapArchiveForProject(
  archive: SdProjectArchiveV1,
  targetProjectId: string,
  targetName: string,
  targetRevision: number,
  nowIso = new Date().toISOString(),
): RemappedArchivePayload {
  const idMap = new Map<string, string>();
  const register = (oldId: string, prefix: string) => {
    if (!idMap.has(oldId)) idMap.set(oldId, makeId(prefix));
  };

  for (const bc of archive.model.boundedContexts) register(bc.id, "bc");
  for (const tb of archive.model.trustBoundaries) register(tb.id, "tb");
  for (const el of archive.model.elements) register(el.id, "el");
  for (const rel of archive.model.relationships) register(rel.id, "rel");
  for (const dn of archive.model.deploymentNodes) register(dn.id, "dn");
  for (const fl of archive.model.runtimeFlows) register(fl.id, "flow");
  for (const vw of archive.views) register(vw.id, "view");
  for (const nfr of archive.model.nfrs) register(nfr.id, "nfr");
  for (const adr of archive.model.adrs) register(adr.id, "adr");

  const workingDoc = remapDocumentWithMap(
    {
      name: targetName,
      description: archive.project.description,
      profiles: archive.project.profiles,
      revision: targetRevision,
      ...archive.model,
      views: archive.views,
    },
    targetProjectId,
    targetName,
    targetRevision,
    idMap,
    true,
    nowIso,
  );

  const snapshots = archive.snapshots.map((snap) => ({
    id: makeId("snap"),
    revision: snap.revision,
    label: snap.label,
    author: snap.author,
    document: remapDocumentWithMap(
      snap.document,
      targetProjectId,
      snap.document.name || targetName,
      snap.revision,
      idMap,
      true,
      snap.createdAt || nowIso,
    ),
    createdAt: snap.createdAt || nowIso,
    updatedAt: snap.updatedAt || nowIso,
  }));

  const proposals = archive.proposals.map((prop) => ({
    id: makeId("prop"),
    title: prop.title,
    rationale: prop.rationale,
    source: prop.source,
    baseRevision: prop.baseRevision,
    status: prop.status,
    operations: remapProposalOperations(prop.operations, idMap),
    validation: structuredClone(prop.validation),
    blastRadius: structuredClone(prop.blastRadius),
    appliedRevision: prop.appliedRevision,
    createdAt: prop.createdAt || nowIso,
    updatedAt: prop.updatedAt || nowIso,
  }));

  return { document: workingDoc, snapshots, proposals };
}

/**
 * Losslessly merges an archive into an existing CanonicalSystemDesignDocument by stable keys,
 * updating matched entities with full metadata (including customStereotype, tags, notes, hierarchy,
 * and ADR links) while keeping existing unrelated entities and existing views intact.
 */
export function mergeArchiveIntoDocument(
  existingDoc: CanonicalSystemDesignDocument,
  archive: SdProjectArchiveV1,
  nowIso = new Date().toISOString(),
): {
  mergedDocument: CanonicalSystemDesignDocument;
  addedViewsCount: number;
} {
  const doc = structuredClone(existingDoc);
  const incomingToMergedId = new Map<string, string>();

  // 1. Bounded contexts
  const bcByKey = new Map(doc.boundedContexts.map((b) => [b.key, b]));
  for (const inc of archive.model.boundedContexts) {
    const existing = bcByKey.get(inc.key);
    if (existing) {
      incomingToMergedId.set(inc.id, existing.id);
      existing.name = inc.name;
      existing.description = inc.description;
      existing.owner = inc.owner;
      existing.colorToken = inc.colorToken;
      existing.updatedAt = nowIso;
    } else {
      const nextId = makeId("bc");
      incomingToMergedId.set(inc.id, nextId);
      const created: BoundedContextRecord = { ...inc, id: nextId, createdAt: nowIso, updatedAt: nowIso };
      doc.boundedContexts.push(created);
      bcByKey.set(created.key, created);
    }
  }

  // 2. Trust boundaries
  const tbByKey = new Map(doc.trustBoundaries.map((t) => [t.key, t]));
  for (const inc of archive.model.trustBoundaries) {
    const existing = tbByKey.get(inc.key);
    if (existing) {
      incomingToMergedId.set(inc.id, existing.id);
      existing.name = inc.name;
      existing.securityTier = inc.securityTier;
      existing.description = inc.description;
      existing.colorToken = inc.colorToken;
      existing.updatedAt = nowIso;
    } else {
      const nextId = makeId("tb");
      incomingToMergedId.set(inc.id, nextId);
      const created: TrustBoundaryRecord = { ...inc, id: nextId, createdAt: nowIso, updatedAt: nowIso };
      doc.trustBoundaries.push(created);
      tbByKey.set(created.key, created);
    }
  }

  // 3. Elements (two-pass so parentElementId resolves across both existing and newly added elements)
  const elByKey = new Map(doc.elements.map((e) => [e.key, e]));
  for (const inc of archive.model.elements) {
    const existing = elByKey.get(inc.key);
    if (existing) {
      incomingToMergedId.set(inc.id, existing.id);
    } else {
      const nextId = makeId("el");
      incomingToMergedId.set(inc.id, nextId);
    }
  }
  const mapRef = (oldId: string | null | undefined): string | null =>
    oldId ? (incomingToMergedId.get(oldId) ?? null) : null;

  for (const inc of archive.model.elements) {
    const existing = elByKey.get(inc.key);
    const parentId = mapRef(inc.parentElementId);
    const bcId = mapRef(inc.boundedContextId);
    const tbId = mapRef(inc.trustBoundaryId);
    if (existing) {
      existing.name = inc.name;
      existing.kind = inc.kind;
      existing.subtype = inc.subtype;
      existing.customStereotype = inc.customStereotype;
      existing.parentElementId = parentId ?? existing.parentElementId;
      existing.boundedContextId = bcId ?? existing.boundedContextId;
      existing.trustBoundaryId = tbId ?? existing.trustBoundaryId;
      existing.technology = inc.technology;
      existing.responsibility = inc.responsibility;
      existing.owner = inc.owner;
      existing.criticality = inc.criticality;
      existing.tags = [...new Set(inc.tags)];
      existing.notes = inc.notes;
      existing.updatedAt = nowIso;
    } else {
      const created: ArchitectureElementRecord = {
        ...inc,
        id: incomingToMergedId.get(inc.id)!,
        parentElementId: parentId,
        boundedContextId: bcId,
        trustBoundaryId: tbId,
        tags: [...new Set(inc.tags)],
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      doc.elements.push(created);
      elByKey.set(created.key, created);
    }
  }

  // 4. Relationships
  const relByKey = new Map(doc.relationships.map((r) => [r.key, r]));
  for (const inc of archive.model.relationships) {
    const srcId = mapRef(inc.sourceElementId);
    const tgtId = mapRef(inc.targetElementId);
    if (!srcId || !tgtId) continue;
    const existing = relByKey.get(inc.key);
    if (existing) {
      incomingToMergedId.set(inc.id, existing.id);
      existing.sourceElementId = srcId;
      existing.targetElementId = tgtId;
      existing.label = inc.label;
      existing.communicationMode = inc.communicationMode;
      existing.protocol = inc.protocol;
      existing.authMechanism = inc.authMechanism;
      existing.encryptionNote = inc.encryptionNote;
      existing.dataClassification = inc.dataClassification;
      existing.latencyBudgetMs = inc.latencyBudgetMs;
      existing.throughputNote = inc.throughputNote;
      existing.notes = inc.notes;
      existing.updatedAt = nowIso;
    } else {
      const nextId = makeId("rel");
      incomingToMergedId.set(inc.id, nextId);
      const created: ArchitectureRelationshipRecord = {
        ...inc,
        id: nextId,
        sourceElementId: srcId,
        targetElementId: tgtId,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      doc.relationships.push(created);
      relByKey.set(created.key, created);
    }
  }

  // 5. Deployment nodes (two-pass for parentNodeId)
  const dnByKey = new Map(doc.deploymentNodes.map((n) => [n.key, n]));
  for (const inc of archive.model.deploymentNodes) {
    const existing = dnByKey.get(inc.key);
    incomingToMergedId.set(inc.id, existing ? existing.id : makeId("dn"));
  }
  for (const inc of archive.model.deploymentNodes) {
    const existing = dnByKey.get(inc.key);
    const parentNodeId = mapRef(inc.parentNodeId);
    const tbId = mapRef(inc.trustBoundaryId);
    if (existing) {
      existing.name = inc.name;
      existing.nodeKind = inc.nodeKind;
      existing.environment = inc.environment;
      existing.parentNodeId = parentNodeId ?? existing.parentNodeId;
      existing.technology = inc.technology;
      existing.trustBoundaryId = tbId ?? existing.trustBoundaryId;
      existing.notes = inc.notes;
      existing.updatedAt = nowIso;
    } else {
      const created: DeploymentNodeRecord = {
        ...inc,
        id: incomingToMergedId.get(inc.id)!,
        parentNodeId,
        trustBoundaryId: tbId,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      doc.deploymentNodes.push(created);
      dnByKey.set(created.key, created);
    }
  }

  // 6. Deployment placements
  const plByPair = new Map(doc.deploymentPlacements.map((p) => [`${p.deploymentNodeId}::${p.elementId}`, p]));
  for (const inc of archive.model.deploymentPlacements) {
    const dnId = mapRef(inc.deploymentNodeId);
    const elId = mapRef(inc.elementId);
    if (!dnId || !elId) continue;
    const pairKey = `${dnId}::${elId}`;
    const existing = plByPair.get(pairKey);
    if (existing) {
      existing.replicas = inc.replicas;
      existing.scalingMode = inc.scalingMode;
      existing.redundancyNote = inc.redundancyNote;
      existing.updatedAt = nowIso;
    } else {
      const created: DeploymentPlacementRecord = {
        ...inc,
        id: makeId("dp"),
        deploymentNodeId: dnId,
        elementId: elId,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      doc.deploymentPlacements.push(created);
      plByPair.set(pairKey, created);
    }
  }

  // 7. Runtime flows
  const flowByKey = new Map(doc.runtimeFlows.map((f) => [f.key, f]));
  for (const inc of archive.model.runtimeFlows) {
    const existing = flowByKey.get(inc.key);
    const flowId = existing ? existing.id : makeId("flow");
    incomingToMergedId.set(inc.id, flowId);
    const mappedSteps = inc.steps
      .map((s) => {
        const srcId = mapRef(s.sourceElementId);
        const tgtId = mapRef(s.targetElementId);
        if (!srcId || !tgtId) return null;
        return {
          ...s,
          id: makeId("fstep"),
          flowId,
          sourceElementId: srcId,
          targetElementId: tgtId,
          relationshipId: mapRef(s.relationshipId),
          createdAt: nowIso,
          updatedAt: nowIso,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
    if (existing) {
      existing.name = inc.name;
      existing.description = inc.description;
      existing.boundedContextId = mapRef(inc.boundedContextId) ?? existing.boundedContextId;
      existing.steps = mappedSteps;
      existing.updatedAt = nowIso;
    } else {
      const created: RuntimeFlowRecord = {
        ...inc,
        id: flowId,
        boundedContextId: mapRef(inc.boundedContextId),
        steps: mappedSteps,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      doc.runtimeFlows.push(created);
      flowByKey.set(created.key, created);
    }
  }

  // 8. NFRs
  const nfrByKey = new Map(doc.nfrs.map((n) => [n.key, n]));
  for (const inc of archive.model.nfrs) {
    const linkedElementIds = [...new Set(inc.linkedElementIds.map((id) => mapRef(id)).filter((x): x is string => Boolean(x)))];
    const existing = nfrByKey.get(inc.key);
    if (existing) {
      existing.category = inc.category;
      existing.title = inc.title;
      existing.targetMetric = inc.targetMetric;
      existing.priority = inc.priority;
      existing.rationale = inc.rationale;
      existing.verificationApproach = inc.verificationApproach;
      existing.linkedElementIds = linkedElementIds;
      existing.updatedAt = nowIso;
    } else {
      const created: NfrRecord = {
        ...inc,
        id: makeId("nfr"),
        linkedElementIds,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      doc.nfrs.push(created);
      nfrByKey.set(created.key, created);
    }
  }

  // 9. Capacity estimates
  const capByKey = new Map(doc.capacityEstimates.map((c) => [c.key, c]));
  for (const inc of archive.model.capacityEstimates) {
    const existing = capByKey.get(inc.key);
    if (existing) {
      Object.assign(existing, {
        ...inc,
        id: existing.id,
        inputs: structuredClone(inc.inputs ?? {}),
        computedMetrics: structuredClone(inc.computedMetrics ?? {}),
        createdAt: existing.createdAt,
        updatedAt: nowIso,
      });
    } else {
      const created: CapacityEstimateRecord = {
        ...inc,
        id: makeId("cap"),
        inputs: structuredClone(inc.inputs ?? {}),
        computedMetrics: structuredClone(inc.computedMetrics ?? {}),
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      doc.capacityEstimates.push(created);
      capByKey.set(created.key, created);
    }
  }

  // 10. ADRs (two-pass so supersededByAdrId resolves cleanly)
  const adrByNum = new Map(doc.adrs.map((a) => [a.adrNumber, a]));
  for (const inc of archive.model.adrs) {
    const existing = adrByNum.get(inc.adrNumber);
    incomingToMergedId.set(inc.id, existing ? existing.id : makeId("adr"));
  }
  for (const inc of archive.model.adrs) {
    const linkedElementIds = [...new Set(inc.linkedElementIds.map((id) => mapRef(id)).filter((x): x is string => Boolean(x)))];
    const supersededByAdrId = mapRef(inc.supersededByAdrId);
    const existing = adrByNum.get(inc.adrNumber);
    if (existing) {
      existing.title = inc.title;
      existing.status = inc.status;
      existing.context = inc.context;
      existing.decision = inc.decision;
      existing.consequences = inc.consequences;
      existing.supersededByAdrId = supersededByAdrId ?? existing.supersededByAdrId;
      existing.linkedElementIds = linkedElementIds;
      existing.updatedAt = nowIso;
    } else {
      const created: AdrRecord = {
        ...inc,
        id: incomingToMergedId.get(inc.id)!,
        supersededByAdrId,
        linkedElementIds,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      doc.adrs.push(created);
      adrByNum.set(created.adrNumber, created);
    }
  }

  // 11. Diagnostic waivers
  doc.diagnosticWaivers = doc.diagnosticWaivers ?? [];
  const waiverByTuple = new Map(
    doc.diagnosticWaivers.map((w) => [`${w.code}::${w.entityType}::${w.entityId}`, w]),
  );
  for (const inc of archive.model.diagnosticWaivers) {
    const targetId = mapRef(inc.entityId);
    if (!targetId) continue;
    const tupleKey = `${inc.code}::${inc.entityType}::${targetId}`;
    const existing = waiverByTuple.get(tupleKey);
    const mappedAdrId = mapRef(inc.adrId);
    if (existing) {
      existing.rationale = inc.rationale;
      existing.adrId = mappedAdrId;
      existing.updatedAt = nowIso;
    } else {
      const created: DiagnosticWaiverRecord = {
        ...inc,
        id: makeId("waiv"),
        entityId: targetId,
        adrId: mappedAdrId,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      doc.diagnosticWaivers.push(created);
      waiverByTuple.set(tupleKey, created);
    }
  }

  // 12. Views: preserve existing views untouched; add non-colliding incoming views with remapped layouts
  const existingViewKeys = new Set(doc.views.map((v) => v.key));
  let addedViewsCount = 0;
  for (const incView of archive.views) {
    if (existingViewKeys.has(incView.key)) continue;
    const mappedNodes: ViewNodeLayout[] = [];
    for (const n of incView.nodes) {
      if (n.targetKind === "deployment_node") {
        const dnId = mapRef(n.deploymentNodeId);
        if (!dnId) continue;
        mappedNodes.push({ ...n, id: makeId("vnode"), elementId: null, deploymentNodeId: dnId });
      } else {
        const elId = mapRef(n.elementId);
        if (!elId) continue;
        mappedNodes.push({ ...n, id: makeId("vnode"), elementId: elId, deploymentNodeId: null });
      }
    }
    const createdView: ArchitectureViewDocument = {
      ...incView,
      id: makeId("view"),
      scopeElementId: mapRef(incView.scopeElementId),
      boundedContextId: mapRef(incView.boundedContextId),
      flowId: mapRef(incView.flowId),
      nodeCount: mappedNodes.length,
      viewport: { ...incView.viewport },
      nodes: mappedNodes,
      frames: incView.frames.map((f) => ({
        ...f,
        id: makeId("vframe"),
        boundedContextId: mapRef(f.boundedContextId),
        trustBoundaryId: mapRef(f.trustBoundaryId),
      })),
      notes: incView.notes.map((nt) => ({ ...nt, id: makeId("vnote") })),
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    doc.views.push(createdView);
    existingViewKeys.add(createdView.key);
    addedViewsCount++;
  }

  // 13. Union profiles
  doc.profiles = [...new Set([...(doc.profiles ?? []), ...(archive.project.profiles ?? [])])];

  return { mergedDocument: doc, addedViewsCount };
}
