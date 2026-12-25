import type {
  ArchitectureViewDocument,
  CanonicalSystemDesignDocument,
  SdImportPreview,
  SystemDesignMutationOp,
} from "../sd.types.js";

export interface ScopedDocumentProjection {
  document: CanonicalSystemDesignDocument;
  scope: {
    mode: "full" | "view";
    viewId?: string;
    viewName?: string;
    viewKey?: string;
    elementCount: number;
    omittedCrossBoundaryRelationships: number;
  };
}

/**
 * Projects a canonical System Design document to a specific Architecture View (matching Diagram view),
 * omitting cross-boundary relationships whose opposite endpoint lies outside the view so generated
 * DSL/Mermaid/Draw.io outputs stay self-contained and syntactically valid.
 */
export function projectDocumentForView(
  doc: CanonicalSystemDesignDocument,
  viewId?: string,
): ScopedDocumentProjection {
  if (!viewId) {
    return {
      document: doc,
      scope: {
        mode: "full",
        elementCount: doc.elements.length,
        omittedCrossBoundaryRelationships: 0,
      },
    };
  }

  const view: ArchitectureViewDocument | undefined = doc.views.find((v) => v.id === viewId || v.key === viewId);
  if (!view) {
    return {
      document: doc,
      scope: {
        mode: "full",
        elementCount: doc.elements.length,
        omittedCrossBoundaryRelationships: 0,
      },
    };
  }

  const explicitElementIds = new Set(view.nodes.filter((n) => n.elementId).map((n) => n.elementId!));
  const explicitDeploymentIds = new Set(view.nodes.filter((n) => n.deploymentNodeId).map((n) => n.deploymentNodeId!));

  // If a view has explicit nodes, use those; otherwise infer default membership by viewType / boundedContext / flow
  let includedElementIds = new Set<string>(explicitElementIds);
  if (includedElementIds.size === 0) {
    if (view.viewType === "flow" && view.flowId) {
      const flow = doc.runtimeFlows.find((f) => f.id === view.flowId);
      for (const s of flow?.steps ?? []) {
        includedElementIds.add(s.sourceElementId);
        includedElementIds.add(s.targetElementId);
      }
    } else if (view.boundedContextId) {
      for (const el of doc.elements) {
        if (el.boundedContextId === view.boundedContextId) includedElementIds.add(el.id);
      }
    } else if (view.scopeElementId) {
      for (const el of doc.elements) {
        if (el.parentElementId === view.scopeElementId) includedElementIds.add(el.id);
      }
    } else if (view.viewType === "context") {
      for (const el of doc.elements) {
        if (el.kind === "actor" || el.kind === "system" || el.kind === "external_system") {
          includedElementIds.add(el.id);
        }
      }
    } else if (view.viewType === "container") {
      for (const el of doc.elements) {
        if (el.kind === "actor" || el.kind === "container" || el.kind === "external_system") {
          includedElementIds.add(el.id);
        }
      }
    } else if (view.viewType === "component") {
      for (const el of doc.elements) {
        if (el.kind === "component") includedElementIds.add(el.id);
      }
    } else if (view.viewType === "deployment") {
      for (const pl of doc.deploymentPlacements) {
        includedElementIds.add(pl.elementId);
      }
    }
  }

  const elements = doc.elements.filter((e) => includedElementIds.has(e.id));
  const elementIdSet = new Set(elements.map((e) => e.id));

  let omittedCrossBoundaryRelationships = 0;
  const relationships = doc.relationships.filter((r) => {
    const srcIn = elementIdSet.has(r.sourceElementId);
    const tgtIn = elementIdSet.has(r.targetElementId);
    if (srcIn && tgtIn) return true;
    if (srcIn || tgtIn) omittedCrossBoundaryRelationships++;
    return false;
  });

  const usedBcIds = new Set(elements.map((e) => e.boundedContextId).filter((x): x is string => Boolean(x)));
  const usedTbIds = new Set(elements.map((e) => e.trustBoundaryId).filter((x): x is string => Boolean(x)));

  const deploymentNodes =
    explicitDeploymentIds.size > 0
      ? doc.deploymentNodes.filter((n) => explicitDeploymentIds.has(n.id))
      : view.viewType === "deployment"
        ? doc.deploymentNodes
        : [];
  const dnIdSet = new Set(deploymentNodes.map((n) => n.id));

  const scopedDoc: CanonicalSystemDesignDocument = {
    ...doc,
    boundedContexts: doc.boundedContexts.filter((b) => usedBcIds.has(b.id) || b.id === view.boundedContextId),
    trustBoundaries: doc.trustBoundaries.filter((t) => usedTbIds.has(t.id)),
    elements,
    relationships,
    deploymentNodes,
    deploymentPlacements: doc.deploymentPlacements.filter(
      (p) => elementIdSet.has(p.elementId) && (dnIdSet.size === 0 || dnIdSet.has(p.deploymentNodeId)),
    ),
    runtimeFlows:
      view.viewType === "flow" && view.flowId
        ? doc.runtimeFlows.filter((f) => f.id === view.flowId)
        : doc.runtimeFlows.filter((f) =>
            f.steps.some((s) => elementIdSet.has(s.sourceElementId) && elementIdSet.has(s.targetElementId)),
          ),
    nfrs: doc.nfrs.filter(
      (n) => n.linkedElementIds.length === 0 || n.linkedElementIds.some((id) => elementIdSet.has(id)),
    ),
    capacityEstimates: doc.capacityEstimates,
    adrs: doc.adrs.filter(
      (a) => a.linkedElementIds.length === 0 || a.linkedElementIds.some((id) => elementIdSet.has(id)),
    ),
    views: [view],
  };

  return {
    document: scopedDoc,
    scope: {
      mode: "view",
      viewId: view.id,
      viewName: view.name,
      viewKey: view.key,
      elementCount: elements.length,
      omittedCrossBoundaryRelationships,
    },
  };
}

export function exportJsonDocument(doc: CanonicalSystemDesignDocument): string {
  return JSON.stringify({ schemaVersion: 2, ...doc }, null, 2);
}

function topoSortByParent<T extends { id: string }>(
  items: readonly T[],
  getParentId: (item: T) => string | null | undefined,
): T[] {
  const byId = new Map(items.map((item) => [item.id, item]));
  const visited = new Set<string>();
  const ordered: T[] = [];
  const visit = (item: T, stack: Set<string>) => {
    if (visited.has(item.id)) return;
    if (stack.has(item.id)) return;
    stack.add(item.id);
    const pid = getParentId(item);
    if (pid && byId.has(pid)) visit(byId.get(pid)!, stack);
    stack.delete(item.id);
    visited.add(item.id);
    ordered.push(item);
  };
  for (const item of items) visit(item, new Set());
  return ordered;
}

export function parseJsonImport(raw: string): SdImportPreview {
  const skippedStatements: string[] = [];
  const warnings: string[] = [];
  let parsed: Partial<CanonicalSystemDesignDocument>;
  try {
    parsed = JSON.parse(raw) as Partial<CanonicalSystemDesignDocument>;
  } catch (err) {
    return {
      format: "json",
      operations: [],
      summary: { elements: 0, relationships: 0, flows: 0, nfrs: 0, adrs: 0 },
      skippedStatements: ["Invalid JSON syntax"],
      warnings: [err instanceof Error ? err.message : "Unable to parse JSON"],
    };
  }

  const ops: SystemDesignMutationOp[] = [];
  const bcById = new Map((parsed.boundedContexts ?? []).map((b) => [b.id, b.key]));
  const tbById = new Map((parsed.trustBoundaries ?? []).map((t) => [t.id, t.key]));
  const elById = new Map((parsed.elements ?? []).map((e) => [e.id, e.key]));
  const relById = new Map((parsed.relationships ?? []).map((r) => [r.id, r.key]));
  const dnById = new Map((parsed.deploymentNodes ?? []).map((n) => [n.id, n.key]));
  const flowById = new Map((parsed.runtimeFlows ?? []).map((f) => [f.id, f.key]));
  const adrById = new Map((parsed.adrs ?? []).map((a) => [a.id, a.adrNumber]));

  if (Array.isArray(parsed.profiles) && parsed.profiles.length > 0) {
    ops.push({ op: "update_project_profiles", profiles: parsed.profiles });
  }

  for (const bc of parsed.boundedContexts ?? []) {
    ops.push({
      op: "create_bounded_context",
      key: bc.key,
      name: bc.name,
      description: bc.description,
      owner: bc.owner,
      colorToken: bc.colorToken,
    });
  }
  for (const tb of parsed.trustBoundaries ?? []) {
    ops.push({
      op: "create_trust_boundary",
      key: tb.key,
      name: tb.name,
      securityTier: tb.securityTier,
      description: tb.description,
      colorToken: tb.colorToken,
    });
  }
  // Sort elements topologically parents-first (handles nested container->container and component->component)
  const orderedEls = topoSortByParent(parsed.elements ?? [], (e) => e.parentElementId);
  for (const el of orderedEls) {
    ops.push({
      op: "create_element",
      key: el.key,
      name: el.name,
      kind: el.kind,
      subtype: el.subtype,
      ...(el.customStereotype ? { customStereotype: el.customStereotype } : {}),
      parentKeyOrId: el.parentElementId ? (elById.get(el.parentElementId) ?? null) : null,
      boundedContextKeyOrId: el.boundedContextId ? (bcById.get(el.boundedContextId) ?? null) : null,
      trustBoundaryKeyOrId: el.trustBoundaryId ? (tbById.get(el.trustBoundaryId) ?? null) : null,
      technology: el.technology,
      responsibility: el.responsibility,
      owner: el.owner,
      criticality: el.criticality,
      tags: el.tags,
      notes: el.notes,
    });
  }
  for (const rel of parsed.relationships ?? []) {
    const src = elById.get(rel.sourceElementId);
    const tgt = elById.get(rel.targetElementId);
    if (!src || !tgt) {
      skippedStatements.push(`relationship:${rel.key} (missing endpoint)`);
      continue;
    }
    ops.push({
      op: "create_relationship",
      key: rel.key,
      sourceKeyOrId: src,
      targetKeyOrId: tgt,
      label: rel.label,
      communicationMode: rel.communicationMode,
      protocol: rel.protocol,
      authMechanism: rel.authMechanism,
      encryptionNote: rel.encryptionNote,
      dataClassification: rel.dataClassification,
      latencyBudgetMs: rel.latencyBudgetMs,
      throughputNote: rel.throughputNote,
      notes: rel.notes,
    });
  }
  const orderedDns = topoSortByParent(parsed.deploymentNodes ?? [], (n) => n.parentNodeId);
  for (const dn of orderedDns) {
    ops.push({
      op: "create_deployment_node",
      key: dn.key,
      name: dn.name,
      nodeKind: dn.nodeKind,
      environment: dn.environment,
      parentNodeKeyOrId: dn.parentNodeId ? (dnById.get(dn.parentNodeId) ?? null) : null,
      technology: dn.technology,
      trustBoundaryKeyOrId: dn.trustBoundaryId ? (tbById.get(dn.trustBoundaryId) ?? null) : null,
      notes: dn.notes,
    });
  }
  for (const pl of parsed.deploymentPlacements ?? []) {
    const dnKey = dnById.get(pl.deploymentNodeId);
    const elKey = elById.get(pl.elementId);
    if (!dnKey || !elKey) continue;
    ops.push({
      op: "upsert_deployment_placement",
      deploymentNodeKeyOrId: dnKey,
      elementKeyOrId: elKey,
      replicas: pl.replicas,
      scalingMode: pl.scalingMode,
      redundancyNote: pl.redundancyNote,
    });
  }
  for (const fl of parsed.runtimeFlows ?? []) {
    ops.push({
      op: "create_flow",
      key: fl.key,
      name: fl.name,
      description: fl.description,
      boundedContextKeyOrId: fl.boundedContextId ? (bcById.get(fl.boundedContextId) ?? null) : null,
      steps: (fl.steps ?? [])
        .filter((s) => elById.has(s.sourceElementId) && elById.has(s.targetElementId))
        .map((s) => ({
          stepOrder: s.stepOrder,
          stepLabel: s.stepLabel,
          stepType: s.stepType,
          sourceKeyOrId: elById.get(s.sourceElementId)!,
          targetKeyOrId: elById.get(s.targetElementId)!,
          relationshipKeyOrId: s.relationshipId ? (relById.get(s.relationshipId) ?? null) : null,
          description: s.description,
          conditionLabel: s.conditionLabel,
          payloadSummary: s.payloadSummary,
          failureModeNote: s.failureModeNote,
        })),
    });
  }
  for (const nfr of parsed.nfrs ?? []) {
    ops.push({
      op: "create_nfr",
      key: nfr.key,
      category: nfr.category,
      title: nfr.title,
      targetMetric: nfr.targetMetric,
      priority: nfr.priority,
      rationale: nfr.rationale,
      verificationApproach: nfr.verificationApproach,
      linkedElementKeys: (nfr.linkedElementIds ?? []).map((id) => elById.get(id)).filter((x): x is string => Boolean(x)),
    });
  }
  for (const cap of parsed.capacityEstimates ?? []) {
    ops.push({
      op: "upsert_capacity_estimate",
      key: cap.key,
      name: cap.name,
      workloadModel: cap.workloadModel ?? "user_traffic",
      inputs: cap.inputs,
      dau: cap.dau,
      requestsPerUserPerDay: cap.requestsPerUserPerDay,
      readWriteRatio: cap.readWriteRatio,
      peakMultiplier: cap.peakMultiplier,
      avgRequestKb: cap.avgRequestKb,
      avgResponseKb: cap.avgResponseKb,
      avgRecordKb: cap.avgRecordKb,
      retentionYears: cap.retentionYears,
      cacheHotRatio: cap.cacheHotRatio,
      notes: cap.notes,
    });
  }
  for (const adr of parsed.adrs ?? []) {
    ops.push({
      op: "create_adr",
      adrNumber: adr.adrNumber,
      title: adr.title,
      status: adr.status,
      context: adr.context,
      decision: adr.decision,
      consequences: adr.consequences,
      linkedElementKeys: (adr.linkedElementIds ?? []).map((id) => elById.get(id)).filter((x): x is string => Boolean(x)),
    });
  }
  for (const waiver of parsed.diagnosticWaivers ?? []) {
    const resolvedKey =
      waiver.entityKey ??
      (waiver.entityType === "element"
        ? elById.get(waiver.entityId)
        : waiver.entityType === "relationship"
          ? relById.get(waiver.entityId)
          : waiver.entityType === "flow"
            ? flowById.get(waiver.entityId)
            : waiver.entityType === "deployment_node"
              ? dnById.get(waiver.entityId)
              : adrById.get(waiver.entityId)?.toString());
    if (!resolvedKey) continue;
    ops.push({
      op: "upsert_diagnostic_waiver",
      code: waiver.code,
      entityType: waiver.entityType,
      entityKeyOrId: resolvedKey,
      rationale: waiver.rationale,
      adrIdOrNumber: waiver.adrId ? (adrById.get(waiver.adrId) ?? null) : null,
    });
  }

  return {
    format: "json",
    operations: ops,
    summary: {
      elements: orderedEls.length,
      relationships: (parsed.relationships ?? []).length,
      flows: (parsed.runtimeFlows ?? []).length,
      nfrs: (parsed.nfrs ?? []).length,
      adrs: (parsed.adrs ?? []).length,
    },
    skippedStatements,
    warnings,
  };
}
