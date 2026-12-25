import crypto from "node:crypto";
import { computeMultiModelCapacity } from "./sd-capacity.service.js";
import { isValidParentKind } from "./sd-validator.service.js";
import type {
  AdrRecord,
  ArchitectureElementRecord,
  ArchitectureRelationshipRecord,
  ArchitectureViewDocument,
  BoundedContextRecord,
  CanonicalSystemDesignDocument,
  CapacityEstimateRecord,
  CapacityWorkloadInputs,
  CapacityWorkloadModel,
  DeploymentNodeRecord,
  DeploymentPlacementRecord,
  DiagnosticWaiverRecord,
  FlowStepInput,
  NfrRecord,
  RuntimeFlowRecord,
  RuntimeFlowStepRecord,
  SystemDesignMutationOp,
  TrustBoundaryRecord,
} from "./sd.types.js";

export interface OpEngineError {
  opIndex: number;
  message: string;
}

export interface OpEngineResult {
  nextDocument: CanonicalSystemDesignDocument;
  errors: OpEngineError[];
  warnings: string[];
  inverseOperations: SystemDesignMutationOp[];
}

function makeId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
}

function cloneDoc(doc: CanonicalSystemDesignDocument): CanonicalSystemDesignDocument {
  const cloned = structuredClone(doc);
  if (!Array.isArray(cloned.profiles)) cloned.profiles = [];
  if (!Array.isArray(cloned.diagnosticWaivers)) cloned.diagnosticWaivers = [];
  return cloned;
}

/**
 * Pure deterministic mutation engine executing all 32 SystemDesignMutationOp operations in order,
 * enforcing canonical invariants (C4 hierarchy, unique keys, ADR superseding cycles, capacity math)
 * and generating exact inverse operations for single-step Undo.
 */
export function applySystemDesignOperations(
  baseDoc: CanonicalSystemDesignDocument,
  operations: SystemDesignMutationOp[],
  nowIso: string = new Date().toISOString(),
): OpEngineResult {
  const doc = cloneDoc(baseDoc);
  const errors: OpEngineError[] = [];
  const warnings: string[] = [];
  const inverseStack: SystemDesignMutationOp[] = [];

  const findBc = (k: string) => doc.boundedContexts.find((x) => x.id === k || x.key === k);
  const findTb = (k: string) => doc.trustBoundaries.find((x) => x.id === k || x.key === k);
  const findEl = (k: string) => doc.elements.find((x) => x.id === k || x.key === k);
  const findRel = (k: string) => doc.relationships.find((x) => x.id === k || x.key === k);
  const findDn = (k: string) => doc.deploymentNodes.find((x) => x.id === k || x.key === k);
  const findFlow = (k: string) => doc.runtimeFlows.find((x) => x.id === k || x.key === k);
  const findView = (k: string) => doc.views.find((x) => x.id === k || x.key === k);
  const findNfr = (k: string) => doc.nfrs.find((x) => x.id === k || x.key === k);
  const findCap = (k: string) => doc.capacityEstimates.find((x) => x.id === k || x.key === k);
  const findAdr = (k: string | number) =>
    doc.adrs.find((x) => x.id === k || x.adrNumber === k || (typeof k === "string" && String(x.adrNumber) === k));

  const resolveLinkedElementIds = (keys: string[] | undefined, opIndex: number): string[] | null => {
    if (!keys) return [];
    const ids: string[] = [];
    for (const k of keys) {
      const el = findEl(k);
      if (!el) {
        errors.push({ opIndex, message: `Unknown linked element "${k}".` });
        return null;
      }
      if (!ids.includes(el.id)) ids.push(el.id);
    }
    return ids;
  };

  const buildFlowSteps = (flowId: string, inputs: FlowStepInput[], opIndex: number): RuntimeFlowStepRecord[] | null => {
    const built: RuntimeFlowStepRecord[] = [];
    for (let i = 0; i < inputs.length; i++) {
      const s = inputs[i]!;
      const src = findEl(s.sourceKeyOrId);
      const tgt = findEl(s.targetKeyOrId);
      if (!src) {
        errors.push({ opIndex, message: `Flow step #${i + 1}: unknown source element "${s.sourceKeyOrId}".` });
        return null;
      }
      if (!tgt) {
        errors.push({ opIndex, message: `Flow step #${i + 1}: unknown target element "${s.targetKeyOrId}".` });
        return null;
      }
      let relId: string | null = null;
      if (s.relationshipKeyOrId) {
        const rel = findRel(s.relationshipKeyOrId);
        if (!rel) {
          errors.push({ opIndex, message: `Flow step #${i + 1}: unknown relationship "${s.relationshipKeyOrId}".` });
          return null;
        }
        relId = rel.id;
      } else {
        const matchedRel = doc.relationships.find((r) => r.sourceElementId === src.id && r.targetElementId === tgt.id);
        relId = matchedRel?.id ?? null;
      }
      const order = s.stepOrder ?? i + 1;
      built.push({
        id: makeId("fstep"),
        flowId,
        stepOrder: order,
        stepLabel: s.stepLabel?.trim() || String(order),
        stepType: s.stepType ?? "sequential",
        sourceElementId: src.id,
        targetElementId: tgt.id,
        relationshipId: relId,
        description: s.description,
        conditionLabel: s.conditionLabel ?? "",
        payloadSummary: s.payloadSummary ?? "",
        failureModeNote: s.failureModeNote ?? "",
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    }
    built.sort((a, b) => a.stepOrder - b.stepOrder);
    return built;
  };

  const toFlowStepInputs = (steps: RuntimeFlowStepRecord[]): FlowStepInput[] =>
    steps.map((s) => ({
      stepOrder: s.stepOrder,
      stepLabel: s.stepLabel,
      stepType: s.stepType,
      sourceKeyOrId: findEl(s.sourceElementId)?.key ?? s.sourceElementId,
      targetKeyOrId: findEl(s.targetElementId)?.key ?? s.targetElementId,
      relationshipKeyOrId: s.relationshipId ? (findRel(s.relationshipId)?.key ?? s.relationshipId) : null,
      description: s.description,
      conditionLabel: s.conditionLabel,
      payloadSummary: s.payloadSummary,
      failureModeNote: s.failureModeNote,
    }));

  const checkElementHierarchy = (el: ArchitectureElementRecord, opIndex: number): boolean => {
    if (!el.parentElementId) return true;
    if (el.parentElementId === el.id) {
      errors.push({ opIndex, message: `Element "${el.key}" cannot be its own parent.` });
      return false;
    }
    const parent = findEl(el.parentElementId);
    if (!parent) {
      errors.push({ opIndex, message: `Parent element "${el.parentElementId}" not found for "${el.key}".` });
      return false;
    }
    if (!isValidParentKind(el.kind, parent.kind)) {
      errors.push({
        opIndex,
        message: `Invalid C4 hierarchy: "${el.kind}" (${el.key}) cannot be contained inside "${parent.kind}" (${parent.key}).`,
      });
      return false;
    }
    const visited = new Set<string>([el.id]);
    let cur: ArchitectureElementRecord | undefined = parent;
    while (cur?.parentElementId) {
      if (visited.has(cur.parentElementId)) {
        errors.push({ opIndex, message: `Circular parent containment detected for element "${el.key}".` });
        return false;
      }
      visited.add(cur.parentElementId);
      cur = findEl(cur.parentElementId);
    }
    return true;
  };

  const checkAdrSupersedeCycle = (adr: AdrRecord, opIndex: number): boolean => {
    if (!adr.supersededByAdrId) return true;
    if (adr.supersededByAdrId === adr.id) {
      errors.push({ opIndex, message: `ADR-${adr.adrNumber} cannot supersede itself.` });
      return false;
    }
    const visited = new Set<string>([adr.id]);
    let cur: AdrRecord | undefined = doc.adrs.find((a) => a.id === adr.supersededByAdrId);
    while (cur?.supersededByAdrId) {
      if (visited.has(cur.supersededByAdrId)) {
        errors.push({ opIndex, message: `Circular ADR superseding chain detected for ADR-${adr.adrNumber}.` });
        return false;
      }
      visited.add(cur.supersededByAdrId);
      cur = doc.adrs.find((a) => a.id === cur!.supersededByAdrId);
    }
    return true;
  };

  for (let i = 0; i < operations.length; i++) {
    const op = operations[i]!;
    switch (op.op) {
      case "create_bounded_context": {
        if (findBc(op.key) || doc.boundedContexts.some((b) => b.name.toLowerCase() === op.name.toLowerCase())) {
          errors.push({ opIndex: i, message: `Bounded context "${op.key}" or name "${op.name}" already exists.` });
          break;
        }
        const rec: BoundedContextRecord = {
          id: makeId("bc"),
          key: op.key,
          name: op.name,
          description: op.description ?? "",
          owner: op.owner ?? "",
          colorToken: op.colorToken ?? "blue",
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        doc.boundedContexts.push(rec);
        inverseStack.push({ op: "delete_bounded_context", keyOrId: rec.key });
        break;
      }
      case "update_bounded_context": {
        const rec = findBc(op.keyOrId);
        if (!rec) {
          errors.push({ opIndex: i, message: `Bounded context "${op.keyOrId}" not found.` });
          break;
        }
        inverseStack.push({
          op: "update_bounded_context",
          keyOrId: rec.key,
          name: rec.name,
          description: rec.description,
          owner: rec.owner,
          colorToken: rec.colorToken,
        });
        if (op.name !== undefined) rec.name = op.name;
        if (op.description !== undefined) rec.description = op.description;
        if (op.owner !== undefined) rec.owner = op.owner;
        if (op.colorToken !== undefined) rec.colorToken = op.colorToken;
        rec.updatedAt = nowIso;
        break;
      }
      case "delete_bounded_context": {
        const idx = doc.boundedContexts.findIndex((b) => b.id === op.keyOrId || b.key === op.keyOrId);
        if (idx < 0) {
          errors.push({ opIndex: i, message: `Bounded context "${op.keyOrId}" not found.` });
          break;
        }
        const [removed] = doc.boundedContexts.splice(idx, 1);
        for (const el of doc.elements) {
          if (el.boundedContextId === removed!.id) el.boundedContextId = null;
        }
        for (const fl of doc.runtimeFlows) {
          if (fl.boundedContextId === removed!.id) fl.boundedContextId = null;
        }
        for (const vw of doc.views) {
          if (vw.boundedContextId === removed!.id) vw.boundedContextId = null;
        }
        inverseStack.push({
          op: "create_bounded_context",
          key: removed!.key,
          name: removed!.name,
          description: removed!.description,
          owner: removed!.owner,
          colorToken: removed!.colorToken,
        });
        break;
      }
      case "create_trust_boundary": {
        if (findTb(op.key) || doc.trustBoundaries.some((t) => t.name.toLowerCase() === op.name.toLowerCase())) {
          errors.push({ opIndex: i, message: `Trust boundary "${op.key}" or name "${op.name}" already exists.` });
          break;
        }
        const rec: TrustBoundaryRecord = {
          id: makeId("tb"),
          key: op.key,
          name: op.name,
          securityTier: op.securityTier,
          description: op.description ?? "",
          colorToken: op.colorToken ?? "amber",
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        doc.trustBoundaries.push(rec);
        inverseStack.push({ op: "delete_trust_boundary", keyOrId: rec.key });
        break;
      }
      case "update_trust_boundary": {
        const rec = findTb(op.keyOrId);
        if (!rec) {
          errors.push({ opIndex: i, message: `Trust boundary "${op.keyOrId}" not found.` });
          break;
        }
        inverseStack.push({
          op: "update_trust_boundary",
          keyOrId: rec.key,
          name: rec.name,
          securityTier: rec.securityTier,
          description: rec.description,
          colorToken: rec.colorToken,
        });
        if (op.name !== undefined) rec.name = op.name;
        if (op.securityTier !== undefined) rec.securityTier = op.securityTier;
        if (op.description !== undefined) rec.description = op.description;
        if (op.colorToken !== undefined) rec.colorToken = op.colorToken;
        rec.updatedAt = nowIso;
        break;
      }
      case "delete_trust_boundary": {
        const idx = doc.trustBoundaries.findIndex((t) => t.id === op.keyOrId || t.key === op.keyOrId);
        if (idx < 0) {
          errors.push({ opIndex: i, message: `Trust boundary "${op.keyOrId}" not found.` });
          break;
        }
        const [removed] = doc.trustBoundaries.splice(idx, 1);
        for (const el of doc.elements) {
          if (el.trustBoundaryId === removed!.id) el.trustBoundaryId = null;
        }
        for (const dn of doc.deploymentNodes) {
          if (dn.trustBoundaryId === removed!.id) dn.trustBoundaryId = null;
        }
        inverseStack.push({
          op: "create_trust_boundary",
          key: removed!.key,
          name: removed!.name,
          securityTier: removed!.securityTier,
          description: removed!.description,
          colorToken: removed!.colorToken,
        });
        break;
      }
      case "create_element": {
        if (findEl(op.key)) {
          errors.push({ opIndex: i, message: `Element key "${op.key}" already exists.` });
          break;
        }
        const parent = op.parentKeyOrId ? findEl(op.parentKeyOrId) : null;
        if (op.parentKeyOrId && !parent) {
          errors.push({ opIndex: i, message: `Parent element "${op.parentKeyOrId}" not found.` });
          break;
        }
        const bc = op.boundedContextKeyOrId ? findBc(op.boundedContextKeyOrId) : null;
        if (op.boundedContextKeyOrId && !bc) {
          errors.push({ opIndex: i, message: `Bounded context "${op.boundedContextKeyOrId}" not found.` });
          break;
        }
        const tb = op.trustBoundaryKeyOrId ? findTb(op.trustBoundaryKeyOrId) : null;
        if (op.trustBoundaryKeyOrId && !tb) {
          errors.push({ opIndex: i, message: `Trust boundary "${op.trustBoundaryKeyOrId}" not found.` });
          break;
        }
        const rec: ArchitectureElementRecord = {
          id: makeId("el"),
          key: op.key,
          name: op.name,
          kind: op.kind,
          subtype: op.subtype ?? (op.kind === "container" ? "service" : "default"),
          customStereotype: op.customStereotype?.trim() ?? "",
          parentElementId: parent?.id ?? null,
          boundedContextId: bc?.id ?? null,
          trustBoundaryId: tb?.id ?? null,
          technology: op.technology ?? "",
          responsibility: op.responsibility ?? "",
          owner: op.owner ?? "",
          criticality: op.criticality ?? "medium",
          tags: op.tags ? [...new Set(op.tags)] : [],
          notes: op.notes ?? "",
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        if (!checkElementHierarchy(rec, i)) break;
        doc.elements.push(rec);
        inverseStack.push({ op: "delete_element", keyOrId: rec.key });
        break;
      }
      case "update_element": {
        const rec = findEl(op.keyOrId);
        if (!rec) {
          errors.push({ opIndex: i, message: `Element "${op.keyOrId}" not found.` });
          break;
        }
        const prev = structuredClone(rec);
        if (op.parentKeyOrId !== undefined) {
          if (op.parentKeyOrId === null) {
            rec.parentElementId = null;
          } else {
            const p = findEl(op.parentKeyOrId);
            if (!p) {
              errors.push({ opIndex: i, message: `Parent element "${op.parentKeyOrId}" not found.` });
              break;
            }
            rec.parentElementId = p.id;
          }
        }
        if (op.boundedContextKeyOrId !== undefined) {
          if (op.boundedContextKeyOrId === null) {
            rec.boundedContextId = null;
          } else {
            const bc = findBc(op.boundedContextKeyOrId);
            if (!bc) {
              errors.push({ opIndex: i, message: `Bounded context "${op.boundedContextKeyOrId}" not found.` });
              break;
            }
            rec.boundedContextId = bc.id;
          }
        }
        if (op.trustBoundaryKeyOrId !== undefined) {
          if (op.trustBoundaryKeyOrId === null) {
            rec.trustBoundaryId = null;
          } else {
            const tb = findTb(op.trustBoundaryKeyOrId);
            if (!tb) {
              errors.push({ opIndex: i, message: `Trust boundary "${op.trustBoundaryKeyOrId}" not found.` });
              break;
            }
            rec.trustBoundaryId = tb.id;
          }
        }
        if (op.name !== undefined) rec.name = op.name;
        if (op.kind !== undefined) rec.kind = op.kind;
        if (op.subtype !== undefined) rec.subtype = op.subtype;
        if (op.customStereotype !== undefined) rec.customStereotype = op.customStereotype.trim();
        if (op.technology !== undefined) rec.technology = op.technology;
        if (op.responsibility !== undefined) rec.responsibility = op.responsibility;
        if (op.owner !== undefined) rec.owner = op.owner;
        if (op.criticality !== undefined) rec.criticality = op.criticality;
        if (op.tags !== undefined) rec.tags = [...new Set(op.tags)];
        if (op.notes !== undefined) rec.notes = op.notes;
        if (!checkElementHierarchy(rec, i)) {
          Object.assign(rec, prev);
          break;
        }
        // Validate existing children remain compatible if element kind changed
        if (op.kind !== undefined && op.kind !== prev.kind) {
          const invalidChild = doc.elements.find(
            (child) => child.parentElementId === rec.id && !isValidParentKind(child.kind, rec.kind),
          );
          if (invalidChild) {
            errors.push({
              opIndex: i,
              message: `Cannot change "${rec.key}" to kind "${rec.kind}" while it contains child "${invalidChild.key}" (${invalidChild.kind}).`,
            });
            Object.assign(rec, prev);
            break;
          }
        }
        rec.updatedAt = nowIso;
        inverseStack.push({
          op: "update_element",
          keyOrId: prev.key,
          name: prev.name,
          kind: prev.kind,
          subtype: prev.subtype,
          customStereotype: prev.customStereotype,
          parentKeyOrId: prev.parentElementId ? (findEl(prev.parentElementId)?.key ?? prev.parentElementId) : null,
          boundedContextKeyOrId: prev.boundedContextId ? (findBc(prev.boundedContextId)?.key ?? prev.boundedContextId) : null,
          trustBoundaryKeyOrId: prev.trustBoundaryId ? (findTb(prev.trustBoundaryId)?.key ?? prev.trustBoundaryId) : null,
          technology: prev.technology,
          responsibility: prev.responsibility,
          owner: prev.owner,
          criticality: prev.criticality,
          tags: prev.tags,
          notes: prev.notes,
        });
        break;
      }
      case "delete_element": {
        const idx = doc.elements.findIndex((e) => e.id === op.keyOrId || e.key === op.keyOrId);
        if (idx < 0) {
          errors.push({ opIndex: i, message: `Element "${op.keyOrId}" not found.` });
          break;
        }
        const [removed] = doc.elements.splice(idx, 1);
        const removedId = removed!.id;
        const removedRels = doc.relationships.filter(
          (r) => r.sourceElementId === removedId || r.targetElementId === removedId,
        );
        doc.relationships = doc.relationships.filter(
          (r) => r.sourceElementId !== removedId && r.targetElementId !== removedId,
        );
        doc.deploymentPlacements = doc.deploymentPlacements.filter((p) => p.elementId !== removedId);
        for (const el of doc.elements) {
          if (el.parentElementId === removedId) el.parentElementId = null;
        }
        for (const fl of doc.runtimeFlows) {
          fl.steps = fl.steps.filter((s) => s.sourceElementId !== removedId && s.targetElementId !== removedId);
        }
        for (const vw of doc.views) {
          vw.nodes = vw.nodes.filter((n) => n.elementId !== removedId);
          if (vw.scopeElementId === removedId) vw.scopeElementId = null;
        }
        for (const nfr of doc.nfrs) {
          nfr.linkedElementIds = nfr.linkedElementIds.filter((id) => id !== removedId);
        }
        for (const adr of doc.adrs) {
          adr.linkedElementIds = adr.linkedElementIds.filter((id) => id !== removedId);
        }
        // Inverse: recreate element first, then relationships (note: reverse order at end!)
        for (const rel of removedRels) {
          const srcKey = rel.sourceElementId === removedId ? removed!.key : (findEl(rel.sourceElementId)?.key ?? rel.sourceElementId);
          const tgtKey = rel.targetElementId === removedId ? removed!.key : (findEl(rel.targetElementId)?.key ?? rel.targetElementId);
          inverseStack.push({
            op: "create_relationship",
            key: rel.key,
            sourceKeyOrId: srcKey,
            targetKeyOrId: tgtKey,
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
        inverseStack.push({
          op: "create_element",
          key: removed!.key,
          name: removed!.name,
          kind: removed!.kind,
          subtype: removed!.subtype,
          parentKeyOrId: removed!.parentElementId ? (findEl(removed!.parentElementId)?.key ?? null) : null,
          boundedContextKeyOrId: removed!.boundedContextId ? (findBc(removed!.boundedContextId)?.key ?? null) : null,
          trustBoundaryKeyOrId: removed!.trustBoundaryId ? (findTb(removed!.trustBoundaryId)?.key ?? null) : null,
          technology: removed!.technology,
          responsibility: removed!.responsibility,
          owner: removed!.owner,
          criticality: removed!.criticality,
          tags: removed!.tags,
          notes: removed!.notes,
        });
        break;
      }
      case "create_relationship": {
        if (findRel(op.key)) {
          errors.push({ opIndex: i, message: `Relationship key "${op.key}" already exists.` });
          break;
        }
        const src = findEl(op.sourceKeyOrId);
        const tgt = findEl(op.targetKeyOrId);
        if (!src) {
          errors.push({ opIndex: i, message: `Relationship source element "${op.sourceKeyOrId}" not found.` });
          break;
        }
        if (!tgt) {
          errors.push({ opIndex: i, message: `Relationship target element "${op.targetKeyOrId}" not found.` });
          break;
        }
        const rec: ArchitectureRelationshipRecord = {
          id: makeId("rel"),
          key: op.key,
          sourceElementId: src.id,
          targetElementId: tgt.id,
          label: op.label,
          communicationMode: op.communicationMode ?? "sync",
          protocol: op.protocol ?? "",
          authMechanism: op.authMechanism ?? "",
          encryptionNote: op.encryptionNote ?? "",
          dataClassification: op.dataClassification ?? "internal",
          latencyBudgetMs: op.latencyBudgetMs ?? null,
          throughputNote: op.throughputNote ?? "",
          notes: op.notes ?? "",
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        doc.relationships.push(rec);
        inverseStack.push({ op: "delete_relationship", keyOrId: rec.key });
        break;
      }
      case "update_relationship": {
        const rec = findRel(op.keyOrId);
        if (!rec) {
          errors.push({ opIndex: i, message: `Relationship "${op.keyOrId}" not found.` });
          break;
        }
        inverseStack.push({
          op: "update_relationship",
          keyOrId: rec.key,
          label: rec.label,
          communicationMode: rec.communicationMode,
          protocol: rec.protocol,
          authMechanism: rec.authMechanism,
          encryptionNote: rec.encryptionNote,
          dataClassification: rec.dataClassification,
          latencyBudgetMs: rec.latencyBudgetMs,
          throughputNote: rec.throughputNote,
          notes: rec.notes,
        });
        if (op.label !== undefined) rec.label = op.label;
        if (op.communicationMode !== undefined) rec.communicationMode = op.communicationMode;
        if (op.protocol !== undefined) rec.protocol = op.protocol;
        if (op.authMechanism !== undefined) rec.authMechanism = op.authMechanism;
        if (op.encryptionNote !== undefined) rec.encryptionNote = op.encryptionNote;
        if (op.dataClassification !== undefined) rec.dataClassification = op.dataClassification;
        if (op.latencyBudgetMs !== undefined) rec.latencyBudgetMs = op.latencyBudgetMs;
        if (op.throughputNote !== undefined) rec.throughputNote = op.throughputNote;
        if (op.notes !== undefined) rec.notes = op.notes;
        rec.updatedAt = nowIso;
        break;
      }
      case "delete_relationship": {
        const idx = doc.relationships.findIndex((r) => r.id === op.keyOrId || r.key === op.keyOrId);
        if (idx < 0) {
          errors.push({ opIndex: i, message: `Relationship "${op.keyOrId}" not found.` });
          break;
        }
        const [removed] = doc.relationships.splice(idx, 1);
        for (const fl of doc.runtimeFlows) {
          for (const st of fl.steps) {
            if (st.relationshipId === removed!.id) st.relationshipId = null;
          }
        }
        inverseStack.push({
          op: "create_relationship",
          key: removed!.key,
          sourceKeyOrId: findEl(removed!.sourceElementId)?.key ?? removed!.sourceElementId,
          targetKeyOrId: findEl(removed!.targetElementId)?.key ?? removed!.targetElementId,
          label: removed!.label,
          communicationMode: removed!.communicationMode,
          protocol: removed!.protocol,
          authMechanism: removed!.authMechanism,
          encryptionNote: removed!.encryptionNote,
          dataClassification: removed!.dataClassification,
          latencyBudgetMs: removed!.latencyBudgetMs,
          throughputNote: removed!.throughputNote,
          notes: removed!.notes,
        });
        break;
      }
      case "create_deployment_node": {
        if (findDn(op.key)) {
          errors.push({ opIndex: i, message: `Deployment node key "${op.key}" already exists.` });
          break;
        }
        const parent = op.parentNodeKeyOrId ? findDn(op.parentNodeKeyOrId) : null;
        if (op.parentNodeKeyOrId && !parent) {
          errors.push({ opIndex: i, message: `Parent deployment node "${op.parentNodeKeyOrId}" not found.` });
          break;
        }
        const tb = op.trustBoundaryKeyOrId ? findTb(op.trustBoundaryKeyOrId) : null;
        if (op.trustBoundaryKeyOrId && !tb) {
          errors.push({ opIndex: i, message: `Trust boundary "${op.trustBoundaryKeyOrId}" not found.` });
          break;
        }
        const rec: DeploymentNodeRecord = {
          id: makeId("dn"),
          key: op.key,
          parentNodeId: parent?.id ?? null,
          name: op.name,
          nodeKind: op.nodeKind,
          environment: op.environment ?? "production",
          technology: op.technology ?? "",
          trustBoundaryId: tb?.id ?? null,
          notes: op.notes ?? "",
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        doc.deploymentNodes.push(rec);
        inverseStack.push({ op: "delete_deployment_node", keyOrId: rec.key });
        break;
      }
      case "update_deployment_node": {
        const rec = findDn(op.keyOrId);
        if (!rec) {
          errors.push({ opIndex: i, message: `Deployment node "${op.keyOrId}" not found.` });
          break;
        }
        inverseStack.push({
          op: "update_deployment_node",
          keyOrId: rec.key,
          name: rec.name,
          nodeKind: rec.nodeKind,
          environment: rec.environment,
          parentNodeKeyOrId: rec.parentNodeId ? (findDn(rec.parentNodeId)?.key ?? null) : null,
          technology: rec.technology,
          trustBoundaryKeyOrId: rec.trustBoundaryId ? (findTb(rec.trustBoundaryId)?.key ?? null) : null,
          notes: rec.notes,
        });
        if (op.name !== undefined) rec.name = op.name;
        if (op.nodeKind !== undefined) rec.nodeKind = op.nodeKind;
        if (op.environment !== undefined) rec.environment = op.environment;
        if (op.technology !== undefined) rec.technology = op.technology;
        if (op.notes !== undefined) rec.notes = op.notes;
        if (op.parentNodeKeyOrId !== undefined) {
          if (op.parentNodeKeyOrId === null) rec.parentNodeId = null;
          else {
            const p = findDn(op.parentNodeKeyOrId);
            if (!p) {
              errors.push({ opIndex: i, message: `Parent deployment node "${op.parentNodeKeyOrId}" not found.` });
              break;
            }
            rec.parentNodeId = p.id;
          }
        }
        if (op.trustBoundaryKeyOrId !== undefined) {
          if (op.trustBoundaryKeyOrId === null) rec.trustBoundaryId = null;
          else {
            const tb = findTb(op.trustBoundaryKeyOrId);
            if (!tb) {
              errors.push({ opIndex: i, message: `Trust boundary "${op.trustBoundaryKeyOrId}" not found.` });
              break;
            }
            rec.trustBoundaryId = tb.id;
          }
        }
        rec.updatedAt = nowIso;
        break;
      }
      case "delete_deployment_node": {
        const idx = doc.deploymentNodes.findIndex((n) => n.id === op.keyOrId || n.key === op.keyOrId);
        if (idx < 0) {
          errors.push({ opIndex: i, message: `Deployment node "${op.keyOrId}" not found.` });
          break;
        }
        const [removed] = doc.deploymentNodes.splice(idx, 1);
        doc.deploymentPlacements = doc.deploymentPlacements.filter((p) => p.deploymentNodeId !== removed!.id);
        for (const vw of doc.views) {
          vw.nodes = vw.nodes.filter((n) => n.deploymentNodeId !== removed!.id);
        }
        inverseStack.push({
          op: "create_deployment_node",
          key: removed!.key,
          name: removed!.name,
          nodeKind: removed!.nodeKind,
          environment: removed!.environment,
          parentNodeKeyOrId: removed!.parentNodeId ? (findDn(removed!.parentNodeId)?.key ?? null) : null,
          technology: removed!.technology,
          trustBoundaryKeyOrId: removed!.trustBoundaryId ? (findTb(removed!.trustBoundaryId)?.key ?? null) : null,
          notes: removed!.notes,
        });
        break;
      }
      case "upsert_deployment_placement": {
        const dn = findDn(op.deploymentNodeKeyOrId);
        const el = findEl(op.elementKeyOrId);
        if (!dn) {
          errors.push({ opIndex: i, message: `Deployment node "${op.deploymentNodeKeyOrId}" not found.` });
          break;
        }
        if (!el) {
          errors.push({ opIndex: i, message: `Element "${op.elementKeyOrId}" not found.` });
          break;
        }
        const existing = doc.deploymentPlacements.find(
          (p) => p.deploymentNodeId === dn.id && p.elementId === el.id,
        );
        if (existing) {
          inverseStack.push({
            op: "upsert_deployment_placement",
            deploymentNodeKeyOrId: dn.key,
            elementKeyOrId: el.key,
            replicas: existing.replicas,
            scalingMode: existing.scalingMode,
            redundancyNote: existing.redundancyNote,
          });
          if (op.replicas !== undefined) existing.replicas = op.replicas;
          if (op.scalingMode !== undefined) existing.scalingMode = op.scalingMode;
          if (op.redundancyNote !== undefined) existing.redundancyNote = op.redundancyNote;
          existing.updatedAt = nowIso;
        } else {
          const rec: DeploymentPlacementRecord = {
            id: makeId("dp"),
            deploymentNodeId: dn.id,
            elementId: el.id,
            replicas: op.replicas ?? 1,
            scalingMode: op.scalingMode ?? "fixed",
            redundancyNote: op.redundancyNote ?? "",
            createdAt: nowIso,
            updatedAt: nowIso,
          };
          doc.deploymentPlacements.push(rec);
          inverseStack.push({
            op: "delete_deployment_placement",
            deploymentNodeKeyOrId: dn.key,
            elementKeyOrId: el.key,
          });
        }
        break;
      }
      case "delete_deployment_placement": {
        const dn = findDn(op.deploymentNodeKeyOrId);
        const el = findEl(op.elementKeyOrId);
        if (!dn || !el) {
          errors.push({ opIndex: i, message: `Placement (${op.deploymentNodeKeyOrId}, ${op.elementKeyOrId}) not found.` });
          break;
        }
        const idx = doc.deploymentPlacements.findIndex((p) => p.deploymentNodeId === dn.id && p.elementId === el.id);
        if (idx < 0) {
          errors.push({ opIndex: i, message: `Placement (${dn.key}, ${el.key}) not found.` });
          break;
        }
        const [removed] = doc.deploymentPlacements.splice(idx, 1);
        inverseStack.push({
          op: "upsert_deployment_placement",
          deploymentNodeKeyOrId: dn.key,
          elementKeyOrId: el.key,
          replicas: removed!.replicas,
          scalingMode: removed!.scalingMode,
          redundancyNote: removed!.redundancyNote,
        });
        break;
      }
      case "create_flow": {
        if (findFlow(op.key)) {
          errors.push({ opIndex: i, message: `Runtime flow key "${op.key}" already exists.` });
          break;
        }
        const bc = op.boundedContextKeyOrId ? findBc(op.boundedContextKeyOrId) : null;
        if (op.boundedContextKeyOrId && !bc) {
          errors.push({ opIndex: i, message: `Bounded context "${op.boundedContextKeyOrId}" not found.` });
          break;
        }
        const flowId = makeId("flow");
        const steps = op.steps ? buildFlowSteps(flowId, op.steps, i) : [];
        if (steps === null) break;
        const rec: RuntimeFlowRecord = {
          id: flowId,
          key: op.key,
          name: op.name,
          description: op.description ?? "",
          boundedContextId: bc?.id ?? null,
          steps,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        doc.runtimeFlows.push(rec);
        inverseStack.push({ op: "delete_flow", keyOrId: rec.key });
        break;
      }
      case "update_flow": {
        const rec = findFlow(op.keyOrId);
        if (!rec) {
          errors.push({ opIndex: i, message: `Runtime flow "${op.keyOrId}" not found.` });
          break;
        }
        inverseStack.push({
          op: "update_flow",
          keyOrId: rec.key,
          name: rec.name,
          description: rec.description,
          boundedContextKeyOrId: rec.boundedContextId ? (findBc(rec.boundedContextId)?.key ?? null) : null,
        });
        if (op.name !== undefined) rec.name = op.name;
        if (op.description !== undefined) rec.description = op.description;
        if (op.boundedContextKeyOrId !== undefined) {
          if (op.boundedContextKeyOrId === null) rec.boundedContextId = null;
          else {
            const bc = findBc(op.boundedContextKeyOrId);
            if (!bc) {
              errors.push({ opIndex: i, message: `Bounded context "${op.boundedContextKeyOrId}" not found.` });
              break;
            }
            rec.boundedContextId = bc.id;
          }
        }
        rec.updatedAt = nowIso;
        break;
      }
      case "replace_flow_steps": {
        const rec = findFlow(op.flowKeyOrId);
        if (!rec) {
          errors.push({ opIndex: i, message: `Runtime flow "${op.flowKeyOrId}" not found.` });
          break;
        }
        const built = buildFlowSteps(rec.id, op.steps, i);
        if (built === null) break;
        inverseStack.push({
          op: "replace_flow_steps",
          flowKeyOrId: rec.key,
          steps: toFlowStepInputs(rec.steps),
        });
        rec.steps = built;
        rec.updatedAt = nowIso;
        break;
      }
      case "delete_flow": {
        const idx = doc.runtimeFlows.findIndex((f) => f.id === op.keyOrId || f.key === op.keyOrId);
        if (idx < 0) {
          errors.push({ opIndex: i, message: `Runtime flow "${op.keyOrId}" not found.` });
          break;
        }
        const [removed] = doc.runtimeFlows.splice(idx, 1);
        for (const vw of doc.views) {
          if (vw.flowId === removed!.id) vw.flowId = null;
        }
        inverseStack.push({
          op: "create_flow",
          key: removed!.key,
          name: removed!.name,
          description: removed!.description,
          boundedContextKeyOrId: removed!.boundedContextId ? (findBc(removed!.boundedContextId)?.key ?? null) : null,
          steps: toFlowStepInputs(removed!.steps),
        });
        break;
      }
      case "create_view": {
        if (findView(op.key)) {
          errors.push({ opIndex: i, message: `View key "${op.key}" already exists.` });
          break;
        }
        const scopeEl = op.scopeElementKeyOrId ? findEl(op.scopeElementKeyOrId) : null;
        if (op.scopeElementKeyOrId && !scopeEl) {
          errors.push({ opIndex: i, message: `Scope element "${op.scopeElementKeyOrId}" not found.` });
          break;
        }
        const bc = op.boundedContextKeyOrId ? findBc(op.boundedContextKeyOrId) : null;
        if (op.boundedContextKeyOrId && !bc) {
          errors.push({ opIndex: i, message: `Bounded context "${op.boundedContextKeyOrId}" not found.` });
          break;
        }
        const fl = op.flowKeyOrId ? findFlow(op.flowKeyOrId) : null;
        if (op.flowKeyOrId && !fl) {
          errors.push({ opIndex: i, message: `Runtime flow "${op.flowKeyOrId}" not found.` });
          break;
        }
        const nodes: ArchitectureViewDocument["nodes"] = [];
        let col = 0;
        for (const ek of op.includeElementKeys ?? []) {
          const el = findEl(ek);
          if (!el) {
            errors.push({ opIndex: i, message: `View include element "${ek}" not found.` });
            break;
          }
          nodes.push({
            id: makeId("vnode"),
            targetKind: "element",
            elementId: el.id,
            deploymentNodeId: null,
            x: (col % 4) * 384 + 64,
            y: Math.floor(col / 4) * 320 + 64,
            width: null,
            height: null,
            isCollapsed: false,
          });
          col++;
        }
        for (const dk of op.includeDeploymentNodeKeys ?? []) {
          const dn = findDn(dk);
          if (!dn) {
            errors.push({ opIndex: i, message: `View include deployment node "${dk}" not found.` });
            break;
          }
          nodes.push({
            id: makeId("vnode"),
            targetKind: "deployment_node",
            elementId: null,
            deploymentNodeId: dn.id,
            x: (col % 4) * 384 + 64,
            y: Math.floor(col / 4) * 320 + 64,
            width: null,
            height: null,
            isCollapsed: false,
          });
          col++;
        }
        const view: ArchitectureViewDocument = {
          id: makeId("view"),
          key: op.key,
          name: op.name,
          viewType: op.viewType,
          scopeElementId: scopeEl?.id ?? null,
          boundedContextId: bc?.id ?? null,
          flowId: fl?.id ?? null,
          density: "auto",
          activePerspective: "none",
          nodeCount: nodes.length,
          isGridVisible: true,
          isSnapToGrid: true,
          viewport: { x: 0, y: 0, zoom: 0.9 },
          nodes,
          frames: [],
          notes: [],
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        doc.views.push(view);
        inverseStack.push({ op: "delete_view", keyOrId: view.key });
        break;
      }
      case "update_view": {
        const vw = findView(op.keyOrId);
        if (!vw) {
          errors.push({ opIndex: i, message: `View "${op.keyOrId}" not found.` });
          break;
        }
        const prevElementKeys = vw.nodes
          .filter((n) => n.elementId)
          .map((n) => findEl(n.elementId!)?.key ?? n.elementId!);
        const prevDeploymentNodeKeys = vw.nodes
          .filter((n) => n.deploymentNodeId)
          .map((n) => findDn(n.deploymentNodeId!)?.key ?? n.deploymentNodeId!);
        inverseStack.push({
          op: "update_view",
          keyOrId: vw.key,
          name: vw.name,
          scopeElementKeyOrId: vw.scopeElementId ? (findEl(vw.scopeElementId)?.key ?? vw.scopeElementId) : null,
          boundedContextKeyOrId: vw.boundedContextId ? (findBc(vw.boundedContextId)?.key ?? vw.boundedContextId) : null,
          flowKeyOrId: vw.flowId ? (findFlow(vw.flowId)?.key ?? vw.flowId) : null,
          density: vw.density,
          activePerspective: vw.activePerspective,
          includeElementKeys: prevElementKeys,
          includeDeploymentNodeKeys: prevDeploymentNodeKeys,
        });
        if (op.scopeElementKeyOrId !== undefined) {
          if (op.scopeElementKeyOrId === null) vw.scopeElementId = null;
          else {
            const el = findEl(op.scopeElementKeyOrId);
            if (!el) {
              errors.push({ opIndex: i, message: `Scope element "${op.scopeElementKeyOrId}" not found.` });
              break;
            }
            vw.scopeElementId = el.id;
          }
        }
        if (op.boundedContextKeyOrId !== undefined) {
          if (op.boundedContextKeyOrId === null) vw.boundedContextId = null;
          else {
            const bc = findBc(op.boundedContextKeyOrId);
            if (!bc) {
              errors.push({ opIndex: i, message: `Bounded context "${op.boundedContextKeyOrId}" not found.` });
              break;
            }
            vw.boundedContextId = bc.id;
          }
        }
        if (op.flowKeyOrId !== undefined) {
          if (op.flowKeyOrId === null) vw.flowId = null;
          else {
            const fl = findFlow(op.flowKeyOrId);
            if (!fl) {
              errors.push({ opIndex: i, message: `Runtime flow "${op.flowKeyOrId}" not found.` });
              break;
            }
            vw.flowId = fl.id;
          }
        }
        if (op.name !== undefined) vw.name = op.name;
        if (op.density !== undefined) vw.density = op.density;
        if (op.activePerspective !== undefined) vw.activePerspective = op.activePerspective;
        if (op.removeElementKeys) {
          const removeIds = new Set(op.removeElementKeys.map((k) => findEl(k)?.id ?? k));
          vw.nodes = vw.nodes.filter((n) => !n.elementId || !removeIds.has(n.elementId));
        }
        if (op.removeDeploymentNodeKeys) {
          const removeDnIds = new Set(op.removeDeploymentNodeKeys.map((k) => findDn(k)?.id ?? k));
          vw.nodes = vw.nodes.filter((n) => !n.deploymentNodeId || !removeDnIds.has(n.deploymentNodeId));
        }
        if (op.includeElementKeys) {
          let col = vw.nodes.length;
          for (const ek of op.includeElementKeys) {
            const el = findEl(ek);
            if (!el) {
              errors.push({ opIndex: i, message: `View include element "${ek}" not found.` });
              break;
            }
            if (!vw.nodes.some((n) => n.elementId === el.id)) {
              vw.nodes.push({
                id: makeId("vnode"),
                targetKind: "element",
                elementId: el.id,
                deploymentNodeId: null,
                x: (col % 4) * 384 + 64,
                y: Math.floor(col / 4) * 320 + 64,
                width: null,
                height: null,
                isCollapsed: false,
              });
              col++;
            }
          }
        }
        if (op.includeDeploymentNodeKeys) {
          let col = vw.nodes.length;
          for (const dk of op.includeDeploymentNodeKeys) {
            const dn = findDn(dk);
            if (!dn) {
              errors.push({ opIndex: i, message: `View include deployment node "${dk}" not found.` });
              break;
            }
            if (!vw.nodes.some((n) => n.deploymentNodeId === dn.id)) {
              vw.nodes.push({
                id: makeId("vnode"),
                targetKind: "deployment_node",
                elementId: null,
                deploymentNodeId: dn.id,
                x: (col % 4) * 384 + 64,
                y: Math.floor(col / 4) * 320 + 64,
                width: null,
                height: null,
                isCollapsed: false,
              });
              col++;
            }
          }
        }
        vw.nodeCount = vw.nodes.length;
        vw.updatedAt = nowIso;
        break;
      }
      case "delete_view": {
        const idx = doc.views.findIndex((v) => v.id === op.keyOrId || v.key === op.keyOrId);
        if (idx < 0) {
          errors.push({ opIndex: i, message: `View "${op.keyOrId}" not found.` });
          break;
        }
        const [removed] = doc.views.splice(idx, 1);
        inverseStack.push({
          op: "create_view",
          key: removed!.key,
          name: removed!.name,
          viewType: removed!.viewType,
          scopeElementKeyOrId: removed!.scopeElementId ? (findEl(removed!.scopeElementId)?.key ?? null) : null,
          boundedContextKeyOrId: removed!.boundedContextId ? (findBc(removed!.boundedContextId)?.key ?? null) : null,
          flowKeyOrId: removed!.flowId ? (findFlow(removed!.flowId)?.key ?? null) : null,
          includeElementKeys: removed!.nodes.filter((n) => n.elementId).map((n) => findEl(n.elementId!)?.key ?? n.elementId!),
        });
        break;
      }
      case "create_nfr": {
        if (findNfr(op.key)) {
          errors.push({ opIndex: i, message: `NFR key "${op.key}" already exists.` });
          break;
        }
        const linkedIds = resolveLinkedElementIds(op.linkedElementKeys, i);
        if (linkedIds === null) break;
        const rec: NfrRecord = {
          id: makeId("nfr"),
          key: op.key,
          category: op.category,
          title: op.title,
          targetMetric: op.targetMetric,
          priority: op.priority ?? "must",
          rationale: op.rationale ?? "",
          verificationApproach: op.verificationApproach ?? "",
          linkedElementIds: linkedIds,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        doc.nfrs.push(rec);
        inverseStack.push({ op: "delete_nfr", keyOrId: rec.key });
        break;
      }
      case "update_nfr": {
        const rec = findNfr(op.keyOrId);
        if (!rec) {
          errors.push({ opIndex: i, message: `NFR "${op.keyOrId}" not found.` });
          break;
        }
        const linkedIds = op.linkedElementKeys !== undefined ? resolveLinkedElementIds(op.linkedElementKeys, i) : undefined;
        if (linkedIds === null) break;
        inverseStack.push({
          op: "update_nfr",
          keyOrId: rec.key,
          category: rec.category,
          title: rec.title,
          targetMetric: rec.targetMetric,
          priority: rec.priority,
          rationale: rec.rationale,
          verificationApproach: rec.verificationApproach,
          linkedElementKeys: rec.linkedElementIds.map((id) => findEl(id)?.key ?? id),
        });
        if (op.category !== undefined) rec.category = op.category;
        if (op.title !== undefined) rec.title = op.title;
        if (op.targetMetric !== undefined) rec.targetMetric = op.targetMetric;
        if (op.priority !== undefined) rec.priority = op.priority;
        if (op.rationale !== undefined) rec.rationale = op.rationale;
        if (op.verificationApproach !== undefined) rec.verificationApproach = op.verificationApproach;
        if (linkedIds !== undefined) rec.linkedElementIds = linkedIds;
        rec.updatedAt = nowIso;
        break;
      }
      case "delete_nfr": {
        const idx = doc.nfrs.findIndex((n) => n.id === op.keyOrId || n.key === op.keyOrId);
        if (idx < 0) {
          errors.push({ opIndex: i, message: `NFR "${op.keyOrId}" not found.` });
          break;
        }
        const [removed] = doc.nfrs.splice(idx, 1);
        inverseStack.push({
          op: "create_nfr",
          key: removed!.key,
          category: removed!.category,
          title: removed!.title,
          targetMetric: removed!.targetMetric,
          priority: removed!.priority,
          rationale: removed!.rationale,
          verificationApproach: removed!.verificationApproach,
          linkedElementKeys: removed!.linkedElementIds.map((id) => findEl(id)?.key ?? id),
        });
        break;
      }
      case "upsert_capacity_estimate": {
        const existing = findCap(op.key);
        const workloadModel: CapacityWorkloadModel =
          op.workloadModel ?? existing?.workloadModel ?? "user_traffic";
        const mergedRawInputs: CapacityWorkloadInputs =
          workloadModel === "user_traffic"
            ? {
                ...(existing?.workloadModel === "user_traffic" ? existing.inputs : {}),
                ...(op.inputs ?? {}),
                ...(op.dau !== undefined ? { dau: op.dau } : {}),
                ...(op.requestsPerUserPerDay !== undefined ? { requestsPerUserPerDay: op.requestsPerUserPerDay } : {}),
                ...(op.readWriteRatio !== undefined ? { readWriteRatio: op.readWriteRatio } : {}),
                ...(op.peakMultiplier !== undefined ? { peakMultiplier: op.peakMultiplier } : {}),
                ...(op.avgRequestKb !== undefined ? { avgRequestKb: op.avgRequestKb } : {}),
                ...(op.avgResponseKb !== undefined ? { avgResponseKb: op.avgResponseKb } : {}),
                ...(op.avgRecordKb !== undefined ? { avgRecordKb: op.avgRecordKb } : {}),
                ...(op.retentionYears !== undefined ? { retentionYears: op.retentionYears } : {}),
                ...(op.cacheHotRatio !== undefined ? { cacheHotRatio: op.cacheHotRatio } : {}),
              }
            : {
                ...(existing?.workloadModel === workloadModel ? existing.inputs : {}),
                ...(op.inputs ?? {}),
              };
        const result = computeMultiModelCapacity(workloadModel, mergedRawInputs);
        if (existing) {
          inverseStack.push({
            op: "upsert_capacity_estimate",
            key: existing.key,
            name: existing.name,
            workloadModel: existing.workloadModel,
            inputs: existing.inputs,
            dau: existing.dau,
            requestsPerUserPerDay: existing.requestsPerUserPerDay,
            readWriteRatio: existing.readWriteRatio,
            peakMultiplier: existing.peakMultiplier,
            avgRequestKb: existing.avgRequestKb,
            avgResponseKb: existing.avgResponseKb,
            avgRecordKb: existing.avgRecordKb,
            retentionYears: existing.retentionYears,
            cacheHotRatio: existing.cacheHotRatio,
            notes: existing.notes,
          });
          Object.assign(existing, {
            name: op.name,
            workloadModel: result.workloadModel,
            inputs: result.inputs,
            computedMetrics: result.computedMetrics,
            ...result.legacyInputs,
            ...result.legacyComputed,
            notes: op.notes ?? existing.notes,
            updatedAt: nowIso,
          });
        } else {
          const rec: CapacityEstimateRecord = {
            id: makeId("cap"),
            key: op.key,
            name: op.name,
            workloadModel: result.workloadModel,
            inputs: result.inputs,
            computedMetrics: result.computedMetrics,
            ...result.legacyInputs,
            ...result.legacyComputed,
            notes: op.notes ?? "",
            createdAt: nowIso,
            updatedAt: nowIso,
          };
          doc.capacityEstimates.push(rec);
          inverseStack.push({ op: "delete_capacity_estimate", keyOrId: rec.key });
        }
        break;
      }
      case "delete_capacity_estimate": {
        const idx = doc.capacityEstimates.findIndex((c) => c.id === op.keyOrId || c.key === op.keyOrId);
        if (idx < 0) {
          errors.push({ opIndex: i, message: `Capacity estimate "${op.keyOrId}" not found.` });
          break;
        }
        const [removed] = doc.capacityEstimates.splice(idx, 1);
        inverseStack.push({
          op: "upsert_capacity_estimate",
          key: removed!.key,
          name: removed!.name,
          workloadModel: removed!.workloadModel,
          inputs: removed!.inputs,
          dau: removed!.dau,
          requestsPerUserPerDay: removed!.requestsPerUserPerDay,
          readWriteRatio: removed!.readWriteRatio,
          peakMultiplier: removed!.peakMultiplier,
          avgRequestKb: removed!.avgRequestKb,
          avgResponseKb: removed!.avgResponseKb,
          avgRecordKb: removed!.avgRecordKb,
          retentionYears: removed!.retentionYears,
          cacheHotRatio: removed!.cacheHotRatio,
          notes: removed!.notes,
        });
        break;
      }
      case "create_adr": {
        const nextNum =
          op.adrNumber ?? (doc.adrs.reduce((max, a) => Math.max(max, a.adrNumber), 0) + 1);
        if (doc.adrs.some((a) => a.adrNumber === nextNum)) {
          errors.push({ opIndex: i, message: `ADR-${nextNum} already exists.` });
          break;
        }
        const linkedIds = resolveLinkedElementIds(op.linkedElementKeys, i);
        if (linkedIds === null) break;
        let supersededById: string | null = null;
        if (op.supersededByAdrNumber != null) {
          const target = doc.adrs.find((a) => a.adrNumber === op.supersededByAdrNumber);
          if (!target) {
            errors.push({ opIndex: i, message: `Superseding ADR-${op.supersededByAdrNumber} not found.` });
            break;
          }
          supersededById = target.id;
        }
        const rec: AdrRecord = {
          id: makeId("adr"),
          adrNumber: nextNum,
          title: op.title,
          status: op.status ?? "proposed",
          context: op.context ?? "",
          decision: op.decision ?? "",
          consequences: op.consequences ?? "",
          supersededByAdrId: supersededById,
          linkedElementIds: linkedIds,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        if (!checkAdrSupersedeCycle(rec, i)) break;
        doc.adrs.push(rec);
        doc.adrs.sort((a, b) => a.adrNumber - b.adrNumber);
        inverseStack.push({ op: "delete_adr", idOrNumber: rec.adrNumber });
        break;
      }
      case "update_adr": {
        const rec = findAdr(op.idOrNumber);
        if (!rec) {
          errors.push({ opIndex: i, message: `ADR "${op.idOrNumber}" not found.` });
          break;
        }
        const linkedIds = op.linkedElementKeys !== undefined ? resolveLinkedElementIds(op.linkedElementKeys, i) : undefined;
        if (linkedIds === null) break;
        const prev = structuredClone(rec);
        if (op.supersededByAdrNumber !== undefined) {
          if (op.supersededByAdrNumber === null) {
            rec.supersededByAdrId = null;
          } else {
            const target = doc.adrs.find((a) => a.adrNumber === op.supersededByAdrNumber);
            if (!target) {
              errors.push({ opIndex: i, message: `Superseding ADR-${op.supersededByAdrNumber} not found.` });
              break;
            }
            rec.supersededByAdrId = target.id;
          }
        }
        if (op.title !== undefined) rec.title = op.title;
        if (op.status !== undefined) rec.status = op.status;
        if (op.context !== undefined) rec.context = op.context;
        if (op.decision !== undefined) rec.decision = op.decision;
        if (op.consequences !== undefined) rec.consequences = op.consequences;
        if (linkedIds !== undefined) rec.linkedElementIds = linkedIds;
        if (!checkAdrSupersedeCycle(rec, i)) {
          Object.assign(rec, prev);
          break;
        }
        rec.updatedAt = nowIso;
        const prevSupersededNum = prev.supersededByAdrId
          ? (doc.adrs.find((a) => a.id === prev.supersededByAdrId)?.adrNumber ?? null)
          : null;
        inverseStack.push({
          op: "update_adr",
          idOrNumber: prev.adrNumber,
          title: prev.title,
          status: prev.status,
          context: prev.context,
          decision: prev.decision,
          consequences: prev.consequences,
          supersededByAdrNumber: prevSupersededNum,
          linkedElementKeys: prev.linkedElementIds.map((id) => findEl(id)?.key ?? id),
        });
        break;
      }
      case "delete_adr": {
        const idx = doc.adrs.findIndex(
          (a) => a.id === op.idOrNumber || a.adrNumber === op.idOrNumber || String(a.adrNumber) === String(op.idOrNumber),
        );
        if (idx < 0) {
          errors.push({ opIndex: i, message: `ADR "${op.idOrNumber}" not found.` });
          break;
        }
        const [removed] = doc.adrs.splice(idx, 1);
        for (const a of doc.adrs) {
          if (a.supersededByAdrId === removed!.id) a.supersededByAdrId = null;
        }
        inverseStack.push({
          op: "create_adr",
          adrNumber: removed!.adrNumber,
          title: removed!.title,
          status: removed!.status,
          context: removed!.context,
          decision: removed!.decision,
          consequences: removed!.consequences,
          linkedElementKeys: removed!.linkedElementIds.map((id) => findEl(id)?.key ?? id),
        });
        break;
      }
      case "update_project_profiles": {
        const prevProfiles = [...(doc.profiles ?? [])];
        doc.profiles = [...new Set(op.profiles)];
        inverseStack.push({ op: "update_project_profiles", profiles: prevProfiles });
        break;
      }
      case "upsert_diagnostic_waiver": {
        const resolveTarget = (): { id: string; key?: string } | null => {
          if (op.entityType === "element") {
            const e = findEl(op.entityKeyOrId);
            return e ? { id: e.id, key: e.key } : null;
          }
          if (op.entityType === "relationship") {
            const r = findRel(op.entityKeyOrId);
            return r ? { id: r.id, key: r.key } : null;
          }
          if (op.entityType === "flow") {
            const f = findFlow(op.entityKeyOrId);
            return f ? { id: f.id, key: f.key } : null;
          }
          if (op.entityType === "deployment_node") {
            const d = findDn(op.entityKeyOrId);
            return d ? { id: d.id, key: d.key } : null;
          }
          const a = findAdr(op.entityKeyOrId);
          return a ? { id: a.id, key: String(a.adrNumber) } : null;
        };
        const target = resolveTarget();
        if (!target) {
          errors.push({
            opIndex: i,
            message: `Waiver target ${op.entityType} "${op.entityKeyOrId}" not found.`,
          });
          break;
        }
        let adrId: string | null = null;
        if (op.adrIdOrNumber != null) {
          const adr = findAdr(op.adrIdOrNumber);
          if (!adr) {
            errors.push({ opIndex: i, message: `Waiver linked ADR "${op.adrIdOrNumber}" not found.` });
            break;
          }
          adrId = adr.id;
        }
        const waivers = (doc.diagnosticWaivers ??= []);
        const existing = waivers.find(
          (w) => w.code === op.code && w.entityType === op.entityType && w.entityId === target.id,
        );
        if (existing) {
          inverseStack.push({
            op: "upsert_diagnostic_waiver",
            code: existing.code,
            entityType: existing.entityType,
            entityKeyOrId: target.key ?? target.id,
            rationale: existing.rationale,
            adrIdOrNumber: existing.adrId ? (doc.adrs.find((a) => a.id === existing.adrId)?.adrNumber ?? existing.adrId) : null,
          });
          existing.rationale = op.rationale.trim();
          existing.adrId = adrId;
          existing.updatedAt = nowIso;
        } else {
          const rec: DiagnosticWaiverRecord = {
            id: makeId("waiv"),
            code: op.code,
            entityType: op.entityType,
            entityId: target.id,
            entityKey: target.key,
            rationale: op.rationale.trim(),
            adrId,
            createdAt: nowIso,
            updatedAt: nowIso,
          };
          waivers.push(rec);
          inverseStack.push({
            op: "delete_diagnostic_waiver",
            code: rec.code,
            entityType: rec.entityType,
            entityKeyOrId: target.key ?? target.id,
          });
        }
        break;
      }
      case "delete_diagnostic_waiver": {
        const resolveTargetId = (): string => {
          if (op.entityType === "element") return findEl(op.entityKeyOrId)?.id ?? op.entityKeyOrId;
          if (op.entityType === "relationship") return findRel(op.entityKeyOrId)?.id ?? op.entityKeyOrId;
          if (op.entityType === "flow") return findFlow(op.entityKeyOrId)?.id ?? op.entityKeyOrId;
          if (op.entityType === "deployment_node") return findDn(op.entityKeyOrId)?.id ?? op.entityKeyOrId;
          return findAdr(op.entityKeyOrId)?.id ?? op.entityKeyOrId;
        };
        const targetId = resolveTargetId();
        const waivers = (doc.diagnosticWaivers ??= []);
        const idx = waivers.findIndex(
          (w) =>
            w.code === op.code &&
            w.entityType === op.entityType &&
            (w.entityId === targetId || w.entityKey === op.entityKeyOrId),
        );
        if (idx < 0) {
          errors.push({
            opIndex: i,
            message: `Diagnostic waiver for ${op.code} on ${op.entityType} "${op.entityKeyOrId}" not found.`,
          });
          break;
        }
        const [removed] = waivers.splice(idx, 1);
        inverseStack.push({
          op: "upsert_diagnostic_waiver",
          code: removed!.code,
          entityType: removed!.entityType,
          entityKeyOrId: removed!.entityKey ?? removed!.entityId,
          rationale: removed!.rationale,
          adrIdOrNumber: removed!.adrId ? (doc.adrs.find((a) => a.id === removed!.adrId)?.adrNumber ?? removed!.adrId) : null,
        });
        break;
      }
    }
  }

  // Cascade cleanup: drop waivers targeting entities removed in this batch and clear deleted ADR links
  const elIds = new Set(doc.elements.map((e) => e.id));
  const relIds = new Set(doc.relationships.map((r) => r.id));
  const flowIds = new Set(doc.runtimeFlows.map((f) => f.id));
  const dnIds = new Set(doc.deploymentNodes.map((n) => n.id));
  const adrIds = new Set(doc.adrs.map((a) => a.id));
  doc.diagnosticWaivers = (doc.diagnosticWaivers ?? [])
    .filter((w) => {
      if (w.entityType === "element") return elIds.has(w.entityId);
      if (w.entityType === "relationship") return relIds.has(w.entityId);
      if (w.entityType === "flow") return flowIds.has(w.entityId);
      if (w.entityType === "deployment_node") return dnIds.has(w.entityId);
      return adrIds.has(w.entityId);
    })
    .map((w) => (w.adrId && !adrIds.has(w.adrId) ? { ...w, adrId: null } : w));

  return {
    nextDocument: doc,
    errors,
    warnings,
    inverseOperations: inverseStack.reverse(),
  };
}
