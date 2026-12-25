import { Inject, Injectable } from "@nestjs/common";
import { asc, eq } from "drizzle-orm";
import { SD_DATABASE } from "../../common/tokens.js";
import type { SdDatabase } from "../../db/database.js";
import {
  sdBoundedContexts,
  sdDeploymentNodes,
  sdDeploymentPlacements,
  sdElements,
  sdRelationships,
  sdRuntimeFlowSteps,
  sdRuntimeFlows,
  sdTrustBoundaries,
} from "../../db/schema.js";
import type {
  ArchitectureElementRecord,
  ArchitectureRelationshipRecord,
  BoundedContextRecord,
  CommunicationMode,
  CriticalityTier,
  DataClassification,
  DeploymentNodeKind,
  DeploymentNodeRecord,
  DeploymentPlacementRecord,
  ElementKind,
  ElementSubtype,
  FlowStepType,
  RuntimeFlowRecord,
  RuntimeFlowStepRecord,
  ScalingMode,
  SecurityTier,
  TrustBoundaryRecord,
} from "./sd.types.js";

function parseJsonStringArray(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export interface CoreModelSlice {
  boundedContexts: BoundedContextRecord[];
  trustBoundaries: TrustBoundaryRecord[];
  elements: ArchitectureElementRecord[];
  relationships: ArchitectureRelationshipRecord[];
  deploymentNodes: DeploymentNodeRecord[];
  deploymentPlacements: DeploymentPlacementRecord[];
  runtimeFlows: RuntimeFlowRecord[];
}

@Injectable()
export class SdModelRepository {
  constructor(@Inject(SD_DATABASE) private readonly database: SdDatabase) {}

  loadCoreModel(projectId: string): CoreModelSlice {
    const db = this.database.db;

    const boundedContexts: BoundedContextRecord[] = db
      .select({
        id: sdBoundedContexts.id,
        key: sdBoundedContexts.key,
        name: sdBoundedContexts.name,
        description: sdBoundedContexts.description,
        owner: sdBoundedContexts.owner,
        colorToken: sdBoundedContexts.colorToken,
        createdAt: sdBoundedContexts.createdAt,
        updatedAt: sdBoundedContexts.updatedAt,
      })
      .from(sdBoundedContexts)
      .where(eq(sdBoundedContexts.projectId, projectId))
      .orderBy(asc(sdBoundedContexts.name))
      .all();

    const trustBoundaries: TrustBoundaryRecord[] = db
      .select({
        id: sdTrustBoundaries.id,
        key: sdTrustBoundaries.key,
        name: sdTrustBoundaries.name,
        securityTier: sdTrustBoundaries.securityTier,
        description: sdTrustBoundaries.description,
        colorToken: sdTrustBoundaries.colorToken,
        createdAt: sdTrustBoundaries.createdAt,
        updatedAt: sdTrustBoundaries.updatedAt,
      })
      .from(sdTrustBoundaries)
      .where(eq(sdTrustBoundaries.projectId, projectId))
      .orderBy(asc(sdTrustBoundaries.name))
      .all()
      .map((r) => ({ ...r, securityTier: r.securityTier as SecurityTier }));

    const elements: ArchitectureElementRecord[] = db
      .select({
        id: sdElements.id,
        key: sdElements.key,
        name: sdElements.name,
        kind: sdElements.kind,
        subtype: sdElements.subtype,
        customStereotype: sdElements.customStereotype,
        parentElementId: sdElements.parentElementId,
        boundedContextId: sdElements.boundedContextId,
        trustBoundaryId: sdElements.trustBoundaryId,
        technology: sdElements.technology,
        responsibility: sdElements.responsibility,
        owner: sdElements.owner,
        criticality: sdElements.criticality,
        tagsJson: sdElements.tagsJson,
        notes: sdElements.notes,
        createdAt: sdElements.createdAt,
        updatedAt: sdElements.updatedAt,
      })
      .from(sdElements)
      .where(eq(sdElements.projectId, projectId))
      .orderBy(asc(sdElements.name))
      .all()
      .map((r) => ({
        id: r.id,
        key: r.key,
        name: r.name,
        kind: r.kind as ElementKind,
        subtype: r.subtype as ElementSubtype,
        customStereotype: r.customStereotype ?? "",
        parentElementId: r.parentElementId,
        boundedContextId: r.boundedContextId,
        trustBoundaryId: r.trustBoundaryId,
        technology: r.technology,
        responsibility: r.responsibility,
        owner: r.owner,
        criticality: r.criticality as CriticalityTier,
        tags: parseJsonStringArray(r.tagsJson),
        notes: r.notes,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
      }));

    const relationships: ArchitectureRelationshipRecord[] = db
      .select({
        id: sdRelationships.id,
        key: sdRelationships.key,
        sourceElementId: sdRelationships.sourceElementId,
        targetElementId: sdRelationships.targetElementId,
        label: sdRelationships.label,
        communicationMode: sdRelationships.communicationMode,
        protocol: sdRelationships.protocol,
        authMechanism: sdRelationships.authMechanism,
        encryptionNote: sdRelationships.encryptionNote,
        dataClassification: sdRelationships.dataClassification,
        latencyBudgetMs: sdRelationships.latencyBudgetMs,
        throughputNote: sdRelationships.throughputNote,
        notes: sdRelationships.notes,
        createdAt: sdRelationships.createdAt,
        updatedAt: sdRelationships.updatedAt,
      })
      .from(sdRelationships)
      .where(eq(sdRelationships.projectId, projectId))
      .orderBy(asc(sdRelationships.key))
      .all()
      .map((r) => ({
        ...r,
        communicationMode: r.communicationMode as CommunicationMode,
        dataClassification: r.dataClassification as DataClassification,
      }));

    const deploymentNodes: DeploymentNodeRecord[] = db
      .select({
        id: sdDeploymentNodes.id,
        key: sdDeploymentNodes.key,
        parentNodeId: sdDeploymentNodes.parentNodeId,
        name: sdDeploymentNodes.name,
        nodeKind: sdDeploymentNodes.nodeKind,
        environment: sdDeploymentNodes.environment,
        technology: sdDeploymentNodes.technology,
        trustBoundaryId: sdDeploymentNodes.trustBoundaryId,
        notes: sdDeploymentNodes.notes,
        createdAt: sdDeploymentNodes.createdAt,
        updatedAt: sdDeploymentNodes.updatedAt,
      })
      .from(sdDeploymentNodes)
      .where(eq(sdDeploymentNodes.projectId, projectId))
      .orderBy(asc(sdDeploymentNodes.name))
      .all()
      .map((r) => ({ ...r, nodeKind: r.nodeKind as DeploymentNodeKind }));

    const deploymentPlacements: DeploymentPlacementRecord[] = db
      .select({
        id: sdDeploymentPlacements.id,
        deploymentNodeId: sdDeploymentPlacements.deploymentNodeId,
        elementId: sdDeploymentPlacements.elementId,
        replicas: sdDeploymentPlacements.replicas,
        scalingMode: sdDeploymentPlacements.scalingMode,
        redundancyNote: sdDeploymentPlacements.redundancyNote,
        createdAt: sdDeploymentPlacements.createdAt,
        updatedAt: sdDeploymentPlacements.updatedAt,
      })
      .from(sdDeploymentPlacements)
      .where(eq(sdDeploymentPlacements.projectId, projectId))
      .all()
      .map((r) => ({ ...r, scalingMode: r.scalingMode as ScalingMode }));

    const flowRows = db
      .select({
        id: sdRuntimeFlows.id,
        key: sdRuntimeFlows.key,
        name: sdRuntimeFlows.name,
        description: sdRuntimeFlows.description,
        boundedContextId: sdRuntimeFlows.boundedContextId,
        createdAt: sdRuntimeFlows.createdAt,
        updatedAt: sdRuntimeFlows.updatedAt,
      })
      .from(sdRuntimeFlows)
      .where(eq(sdRuntimeFlows.projectId, projectId))
      .orderBy(asc(sdRuntimeFlows.name))
      .all();

    const stepRows = db
      .select({
        id: sdRuntimeFlowSteps.id,
        flowId: sdRuntimeFlowSteps.flowId,
        stepOrder: sdRuntimeFlowSteps.stepOrder,
        stepLabel: sdRuntimeFlowSteps.stepLabel,
        stepType: sdRuntimeFlowSteps.stepType,
        sourceElementId: sdRuntimeFlowSteps.sourceElementId,
        targetElementId: sdRuntimeFlowSteps.targetElementId,
        relationshipId: sdRuntimeFlowSteps.relationshipId,
        description: sdRuntimeFlowSteps.description,
        conditionLabel: sdRuntimeFlowSteps.conditionLabel,
        payloadSummary: sdRuntimeFlowSteps.payloadSummary,
        failureModeNote: sdRuntimeFlowSteps.failureModeNote,
        createdAt: sdRuntimeFlowSteps.createdAt,
        updatedAt: sdRuntimeFlowSteps.updatedAt,
      })
      .from(sdRuntimeFlowSteps)
      .where(eq(sdRuntimeFlowSteps.projectId, projectId))
      .orderBy(asc(sdRuntimeFlowSteps.stepOrder))
      .all();

    const stepsByFlow = new Map<string, RuntimeFlowStepRecord[]>();
    for (const s of stepRows) {
      const list = stepsByFlow.get(s.flowId) ?? [];
      list.push({ ...s, stepType: s.stepType as FlowStepType });
      stepsByFlow.set(s.flowId, list);
    }

    const runtimeFlows: RuntimeFlowRecord[] = flowRows.map((f) => ({
      ...f,
      steps: stepsByFlow.get(f.id) ?? [],
    }));

    return {
      boundedContexts,
      trustBoundaries,
      elements,
      relationships,
      deploymentNodes,
      deploymentPlacements,
      runtimeFlows,
    };
  }

  /** Replace core canonical tables for a project (MUST be invoked inside an active SQLite transaction). */
  replaceCoreModel(projectId: string, slice: CoreModelSlice): void {
    const db = this.database.db;

    db.delete(sdRuntimeFlowSteps).where(eq(sdRuntimeFlowSteps.projectId, projectId)).run();
    db.delete(sdRuntimeFlows).where(eq(sdRuntimeFlows.projectId, projectId)).run();
    db.delete(sdDeploymentPlacements).where(eq(sdDeploymentPlacements.projectId, projectId)).run();
    db.delete(sdDeploymentNodes).where(eq(sdDeploymentNodes.projectId, projectId)).run();
    db.delete(sdRelationships).where(eq(sdRelationships.projectId, projectId)).run();
    db.delete(sdElements).where(eq(sdElements.projectId, projectId)).run();
    db.delete(sdTrustBoundaries).where(eq(sdTrustBoundaries.projectId, projectId)).run();
    db.delete(sdBoundedContexts).where(eq(sdBoundedContexts.projectId, projectId)).run();

    if (slice.boundedContexts.length > 0) {
      db.insert(sdBoundedContexts)
        .values(slice.boundedContexts.map((b) => ({ ...b, projectId })))
        .run();
    }
    if (slice.trustBoundaries.length > 0) {
      db.insert(sdTrustBoundaries)
        .values(slice.trustBoundaries.map((t) => ({ ...t, projectId })))
        .run();
    }
    if (slice.elements.length > 0) {
      // Insert with null parentElementId first to guarantee FK topological safety, then set parents
      db.insert(sdElements)
        .values(
          slice.elements.map((e) => ({
            id: e.id,
            projectId,
            key: e.key,
            name: e.name,
            kind: e.kind,
            subtype: e.subtype,
            customStereotype: e.customStereotype ?? "",
            parentElementId: null,
            boundedContextId: e.boundedContextId,
            trustBoundaryId: e.trustBoundaryId,
            technology: e.technology,
            responsibility: e.responsibility,
            owner: e.owner,
            criticality: e.criticality,
            tagsJson: JSON.stringify(e.tags),
            notes: e.notes,
            createdAt: e.createdAt,
            updatedAt: e.updatedAt,
          })),
        )
        .run();
      for (const e of slice.elements) {
        if (e.parentElementId) {
          db.update(sdElements)
            .set({ parentElementId: e.parentElementId })
            .where(eq(sdElements.id, e.id))
            .run();
        }
      }
    }
    if (slice.relationships.length > 0) {
      db.insert(sdRelationships)
        .values(slice.relationships.map((r) => ({ ...r, projectId })))
        .run();
    }
    if (slice.deploymentNodes.length > 0) {
      db.insert(sdDeploymentNodes)
        .values(slice.deploymentNodes.map((n) => ({ ...n, parentNodeId: null, projectId })))
        .run();
      for (const n of slice.deploymentNodes) {
        if (n.parentNodeId) {
          db.update(sdDeploymentNodes)
            .set({ parentNodeId: n.parentNodeId })
            .where(eq(sdDeploymentNodes.id, n.id))
            .run();
        }
      }
    }
    if (slice.deploymentPlacements.length > 0) {
      db.insert(sdDeploymentPlacements)
        .values(slice.deploymentPlacements.map((p) => ({ ...p, projectId })))
        .run();
    }
    if (slice.runtimeFlows.length > 0) {
      db.insert(sdRuntimeFlows)
        .values(
          slice.runtimeFlows.map((f) => ({
            id: f.id,
            projectId,
            key: f.key,
            name: f.name,
            description: f.description,
            boundedContextId: f.boundedContextId,
            createdAt: f.createdAt,
            updatedAt: f.updatedAt,
          })),
        )
        .run();
      const allSteps = slice.runtimeFlows.flatMap((f) =>
        f.steps.map((s) => ({ ...s, flowId: f.id, projectId })),
      );
      if (allSteps.length > 0) {
        db.insert(sdRuntimeFlowSteps).values(allSteps).run();
      }
    }
  }
}
