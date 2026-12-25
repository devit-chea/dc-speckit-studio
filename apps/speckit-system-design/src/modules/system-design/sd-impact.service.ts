import { Injectable } from "@nestjs/common";
import type { CanonicalSystemDesignDocument, SdBlastRadius, SystemDesignMutationOp } from "./sd.types.js";

@Injectable()
export class SdImpactService {
  computeBlastRadius(doc: CanonicalSystemDesignDocument, operations: SystemDesignMutationOp[]): SdBlastRadius {
    const affectedElementKeys = new Set<string>();
    const affectedRelationshipKeys = new Set<string>();
    const affectedViewKeys = new Set<string>();
    const affectedFlowKeys = new Set<string>();
    const affectedDeploymentNodeKeys = new Set<string>();
    const affectedNfrKeys = new Set<string>();
    const affectedAdrNumbers = new Set<number>();
    let isDestructive = false;

    const findEl = (keyOrId: string) => doc.elements.find((e) => e.id === keyOrId || e.key === keyOrId);
    const findRel = (keyOrId: string) => doc.relationships.find((r) => r.id === keyOrId || r.key === keyOrId);
    const findDn = (keyOrId: string) => doc.deploymentNodes.find((n) => n.id === keyOrId || n.key === keyOrId);

    for (const op of operations) {
      switch (op.op) {
        case "delete_element": {
          isDestructive = true;
          const el = findEl(op.keyOrId);
          if (!el) break;
          affectedElementKeys.add(el.key);
          for (const rel of doc.relationships) {
            if (rel.sourceElementId === el.id || rel.targetElementId === el.id) {
              affectedRelationshipKeys.add(rel.key);
            }
          }
          for (const view of doc.views) {
            if (view.scopeElementId === el.id || view.nodes.some((n) => n.elementId === el.id)) {
              affectedViewKeys.add(view.key);
            }
          }
          for (const flow of doc.runtimeFlows) {
            if (flow.steps.some((s) => s.sourceElementId === el.id || s.targetElementId === el.id)) {
              affectedFlowKeys.add(flow.key);
            }
          }
          for (const pl of doc.deploymentPlacements) {
            if (pl.elementId === el.id) {
              const dn = doc.deploymentNodes.find((n) => n.id === pl.deploymentNodeId);
              if (dn) affectedDeploymentNodeKeys.add(dn.key);
            }
          }
          for (const nfr of doc.nfrs) {
            if (nfr.linkedElementIds.includes(el.id)) affectedNfrKeys.add(nfr.key);
          }
          for (const adr of doc.adrs) {
            if (adr.linkedElementIds.includes(el.id)) affectedAdrNumbers.add(adr.adrNumber);
          }
          break;
        }
        case "delete_relationship": {
          isDestructive = true;
          const rel = findRel(op.keyOrId);
          if (rel) affectedRelationshipKeys.add(rel.key);
          break;
        }
        case "delete_deployment_node": {
          isDestructive = true;
          const dn = findDn(op.keyOrId);
          if (dn) affectedDeploymentNodeKeys.add(dn.key);
          break;
        }
        case "delete_flow": {
          isDestructive = true;
          const flow = doc.runtimeFlows.find((f) => f.id === op.keyOrId || f.key === op.keyOrId);
          if (flow) affectedFlowKeys.add(flow.key);
          break;
        }
        case "delete_view": {
          isDestructive = true;
          const view = doc.views.find((v) => v.id === op.keyOrId || v.key === op.keyOrId);
          if (view) affectedViewKeys.add(view.key);
          break;
        }
        case "delete_nfr": {
          isDestructive = true;
          const nfr = doc.nfrs.find((n) => n.id === op.keyOrId || n.key === op.keyOrId);
          if (nfr) affectedNfrKeys.add(nfr.key);
          break;
        }
        case "delete_adr": {
          isDestructive = true;
          const adr = doc.adrs.find((a) => a.id === op.idOrNumber || a.adrNumber === op.idOrNumber);
          if (adr) affectedAdrNumbers.add(adr.adrNumber);
          break;
        }
        case "delete_bounded_context":
        case "delete_trust_boundary":
        case "delete_capacity_estimate":
        case "delete_deployment_placement": {
          isDestructive = true;
          break;
        }
        default:
          break;
      }
    }

    const parts: string[] = [];
    if (affectedElementKeys.size > 0) parts.push(`${affectedElementKeys.size} element(s)`);
    if (affectedRelationshipKeys.size > 0) parts.push(`${affectedRelationshipKeys.size} relationship(s)`);
    if (affectedViewKeys.size > 0) parts.push(`${affectedViewKeys.size} view(s)`);
    if (affectedFlowKeys.size > 0) parts.push(`${affectedFlowKeys.size} flow(s)`);
    if (affectedDeploymentNodeKeys.size > 0) parts.push(`${affectedDeploymentNodeKeys.size} deployment node(s)`);
    if (affectedNfrKeys.size > 0) parts.push(`${affectedNfrKeys.size} NFR(s)`);
    if (affectedAdrNumbers.size > 0) parts.push(`${affectedAdrNumbers.size} ADR(s)`);

    return {
      isDestructive,
      affectedElementKeys: [...affectedElementKeys],
      affectedRelationshipKeys: [...affectedRelationshipKeys],
      affectedViewKeys: [...affectedViewKeys],
      affectedFlowKeys: [...affectedFlowKeys],
      affectedDeploymentNodeKeys: [...affectedDeploymentNodeKeys],
      affectedNfrKeys: [...affectedNfrKeys],
      affectedAdrNumbers: [...affectedAdrNumbers].sort((a, b) => a - b),
      summary: isDestructive
        ? parts.length > 0
          ? `Destructive change affecting ${parts.join(", ")}.`
          : "Contains destructive deletion operation(s)."
        : "Non-destructive additive or update operations.",
    };
  }
}
