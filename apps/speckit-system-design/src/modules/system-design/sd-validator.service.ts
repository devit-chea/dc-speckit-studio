import { Injectable } from "@nestjs/common";
import type {
  ArchitectureElementRecord,
  CanonicalSystemDesignDocument,
  DiagnosticWaiverRecord,
  ElementSubtype,
  ScalingMode,
  SdDiagnostic,
  SdDiagnosticsSummary,
  WaivedSdDiagnostic,
} from "./sd.types.js";

const DATASTORE_SUBTYPES = new Set<ElementSubtype>([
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
]);

const LOCAL_STORE_SUBTYPES = new Set<ElementSubtype>(["embedded_db", "file_system"]);

const BROKER_OR_ANALYTICS_SUBTYPES = new Set<ElementSubtype>([
  "queue",
  "event_stream",
  "data_warehouse",
  "search_index",
]);

const CLIENT_OR_DEVICE_SUBTYPES = new Set<ElementSubtype>([
  "web_app",
  "mobile_app",
  "desktop_app",
  "cli_app",
  "browser_extension",
  "embedded_db",
  "file_system",
  "firmware",
  "sensor_actuator",
]);

const REDUNDANT_OR_EXEMPT_SCALING = new Set<ScalingMode>([
  "active_active",
  "active_passive",
  "serverless",
  "horizontal_auto",
  "edge_distributed",
  "per_user_device",
  "embedded_single_node",
  "batch_ephemeral",
]);

/**
 * Flexible non-cyclic C4 containment:
 * - actor / external_system: top-level only
 * - system: null or system
 * - container: null, system, or container (e.g., embedded DB inside mobile/desktop app or sidecar)
 * - component: container or component (e.g., nested modules in modular monoliths, SDKs, firmware)
 */
export function isValidParentKind(
  childKind: ArchitectureElementRecord["kind"],
  parentKind: ArchitectureElementRecord["kind"],
): boolean {
  if (childKind === "actor" || childKind === "external_system") return false;
  if (childKind === "system") return parentKind === "system";
  if (childKind === "container") return parentKind === "system" || parentKind === "container";
  if (childKind === "component") return parentKind === "container" || parentKind === "component";
  return false;
}

@Injectable()
export class SdValidatorService {
  validate(doc: CanonicalSystemDesignDocument): SdDiagnostic[] {
    const diagnostics: SdDiagnostic[] = [];
    const byId = new Map(doc.elements.map((e) => [e.id, e]));
    const relById = new Map(doc.relationships.map((r) => [r.id, r]));

    // 10. Duplicate canonical keys / ADR numbers
    const seenElKeys = new Set<string>();
    for (const el of doc.elements) {
      if (seenElKeys.has(el.key)) {
        diagnostics.push({
          id: `dup_el_${el.id}`,
          code: "DUPLICATE_KEY",
          severity: "error",
          message: `Duplicate element key "${el.key}".`,
          entityType: "element",
          entityId: el.id,
          entityKey: el.key,
          suggestion: "Assign a unique lowercase key to each architecture element.",
        });
      }
      seenElKeys.add(el.key);
    }
    const seenAdrNumbers = new Set<number>();
    for (const adr of doc.adrs) {
      if (seenAdrNumbers.has(adr.adrNumber)) {
        diagnostics.push({
          id: `dup_adr_${adr.id}`,
          code: "DUPLICATE_KEY",
          severity: "error",
          message: `Duplicate ADR number ADR-${String(adr.adrNumber).padStart(3, "0")}.`,
          entityType: "adr",
          entityId: adr.id,
          suggestion: "Assign sequential unique ADR numbers.",
        });
      }
      seenAdrNumbers.add(adr.adrNumber);
    }

    // 7. Invalid C4 hierarchy or parent cycles
    for (const el of doc.elements) {
      if (!el.parentElementId) continue;
      const parent = byId.get(el.parentElementId);
      if (!parent || !isValidParentKind(el.kind, parent.kind)) {
        diagnostics.push({
          id: `hier_${el.id}`,
          code: "INVALID_HIERARCHY",
          severity: "error",
          message: `Element "${el.name}" (${el.kind}) has invalid parent "${parent?.name ?? el.parentElementId}".`,
          entityType: "element",
          entityId: el.id,
          entityKey: el.key,
          suggestion:
            "Follow containment rules: component -> container/component, container -> system/container, system -> system; actors & external systems are top-level.",
        });
        continue;
      }
      // Parent cycle check
      const visited = new Set<string>([el.id]);
      let cur: ArchitectureElementRecord | undefined = parent;
      while (cur?.parentElementId) {
        if (visited.has(cur.parentElementId)) {
          diagnostics.push({
            id: `hier_cycle_${el.id}`,
            code: "INVALID_HIERARCHY",
            severity: "error",
            message: `Element "${el.name}" participates in a circular parent containment cycle.`,
            entityType: "element",
            entityId: el.id,
            entityKey: el.key,
            suggestion: "Break the circular parentElementId chain.",
          });
          break;
        }
        visited.add(cur.parentElementId);
        cur = byId.get(cur.parentElementId);
      }
    }

    // Relationship rules: 1. PUBLIC_TO_DATASTORE, 2. TRUST_BOUNDARY_UNSECURED, 8. MISSING_PROTOCOL
    const connectedIds = new Set<string>();
    const syncAdj = new Map<string, string[]>();

    for (const rel of doc.relationships) {
      connectedIds.add(rel.sourceElementId);
      connectedIds.add(rel.targetElementId);
      const src = byId.get(rel.sourceElementId);
      const tgt = byId.get(rel.targetElementId);
      if (!src || !tgt) continue;

      // Only blocking synchronous calls participate in sync-deadlock cycles
      if (rel.communicationMode === "sync") {
        const list = syncAdj.get(src.id) ?? [];
        list.push(tgt.id);
        syncAdj.set(src.id, list);
      }

      if (
        (src.kind === "actor" || src.kind === "external_system") &&
        tgt.kind === "container" &&
        DATASTORE_SUBTYPES.has(tgt.subtype)
      ) {
        // Context-aware exemptions:
        // (a) Local on-device store accessed over local_ipc or hosted inside a client app
        const tgtParent = tgt.parentElementId ? byId.get(tgt.parentElementId) : undefined;
        const isLocalOnDeviceStore =
          LOCAL_STORE_SUBTYPES.has(tgt.subtype) &&
          (rel.communicationMode === "local_ipc" ||
            (tgtParent !== undefined && CLIENT_OR_DEVICE_SUBTYPES.has(tgtParent.subtype)));

        // (b) Authenticated & encrypted ingress to a dedicated broker/stream or governed analytics warehouse
        const hasAuthAndEncryption = Boolean(rel.authMechanism.trim() && rel.encryptionNote.trim());
        const isGovernedBrokerOrAnalytics = BROKER_OR_ANALYTICS_SUBTYPES.has(tgt.subtype) && hasAuthAndEncryption;

        if (!isLocalOnDeviceStore && !isGovernedBrokerOrAnalytics) {
          diagnostics.push({
            id: `pub_ds_${rel.id}`,
            code: "PUBLIC_TO_DATASTORE",
            severity: "error",
            message: `External/public "${src.name}" connects directly to datastore "${tgt.name}" (${tgt.subtype}) without an intermediary.`,
            entityType: "relationship",
            entityId: rel.id,
            entityKey: rel.key,
            suggestion:
              "Route traffic through an API Gateway or application service with authentication and authorization (or document auth/encryption if using a dedicated ingress broker/warehouse).",
          });
        }
      }

      if (
        src.trustBoundaryId !== tgt.trustBoundaryId &&
        (src.trustBoundaryId !== null || tgt.trustBoundaryId !== null) &&
        !rel.authMechanism.trim() &&
        !rel.encryptionNote.trim()
      ) {
        diagnostics.push({
          id: `tb_unsec_${rel.id}`,
          code: "TRUST_BOUNDARY_UNSECURED",
          severity: "warning",
          message: `Relationship "${src.name} -> ${tgt.name}" crosses a trust boundary without auth or encryption metadata.`,
          entityType: "relationship",
          entityId: rel.id,
          entityKey: rel.key,
          suggestion: "Specify authMechanism (e.g., OAuth2 JWT, mTLS) and encryptionNote (e.g., TLS 1.3).",
        });
      }

      if (!rel.protocol.trim()) {
        diagnostics.push({
          id: `no_proto_${rel.id}`,
          code: "MISSING_PROTOCOL",
          severity: "warning",
          message: `Relationship "${rel.label}" (${src.name} -> ${tgt.name}) is missing a protocol/transport label.`,
          entityType: "relationship",
          entityId: rel.id,
          entityKey: rel.key,
          suggestion: "Add a protocol such as HTTPS/REST, gRPC, Kafka, SQL, WebSocket, MQTT, or IPC.",
        });
      }
    }

    // 3. Circular synchronous dependencies (DFS color marking)
    const color = new Map<string, 0 | 1 | 2>();
    const reportedCycleNodes = new Set<string>();
    const stack: string[] = [];
    const dfs = (u: string) => {
      color.set(u, 1);
      stack.push(u);
      for (const v of syncAdj.get(u) ?? []) {
        const c = color.get(v) ?? 0;
        if (c === 1) {
          const idx = stack.indexOf(v);
          const cycleIds = idx >= 0 ? stack.slice(idx) : [u, v];
          for (const cid of cycleIds) {
            if (reportedCycleNodes.has(cid)) continue;
            reportedCycleNodes.add(cid);
            const el = byId.get(cid);
            if (el) {
              diagnostics.push({
                id: `cycle_${cid}`,
                code: "CIRCULAR_SYNC_DEPENDENCY",
                severity: "error",
                message: `Element "${el.name}" participates in a circular synchronous dependency (${cycleIds.map((id) => byId.get(id)?.name ?? id).join(" -> ")}).`,
                entityType: "element",
                entityId: el.id,
                entityKey: el.key,
                suggestion:
                  "Break the synchronous cycle using asynchronous events/queues, bidirectional real-time channels, or extract a shared service.",
              });
            }
          }
        } else if (c === 0) {
          dfs(v);
        }
      }
      stack.pop();
      color.set(u, 2);
    };
    for (const el of doc.elements) {
      if ((color.get(el.id) ?? 0) === 0) dfs(el.id);
    }

    // Build parent/child & placement lookup for rules 4, 5, 9
    const hasChild = new Set<string>();
    for (const el of doc.elements) {
      if (el.parentElementId) hasChild.add(el.parentElementId);
    }
    const placementsByElement = new Map<string, typeof doc.deploymentPlacements>();
    for (const p of doc.deploymentPlacements) {
      const list = placementsByElement.get(p.elementId) ?? [];
      list.push(p);
      placementsByElement.set(p.elementId, list);
    }

    for (const el of doc.elements) {
      // 4. CRITICAL_SPOF (context-aware: skip client-side apps and per-device/embedded units)
      if (el.criticality === "critical" && el.kind === "container" && !CLIENT_OR_DEVICE_SUBTYPES.has(el.subtype)) {
        const placements = placementsByElement.get(el.id) ?? [];
        const hasRedundancy =
          placements.length >= 2 ||
          placements.some((p) => p.replicas >= 2 || REDUNDANT_OR_EXEMPT_SCALING.has(p.scalingMode));
        if (!hasRedundancy) {
          diagnostics.push({
            id: `spof_${el.id}`,
            code: "CRITICAL_SPOF",
            severity: "warning",
            message: `Critical container "${el.name}" has no redundant deployment placement (single point of failure risk).`,
            entityType: "element",
            entityId: el.id,
            entityKey: el.key,
            suggestion:
              "Map this container to deployment node(s) with >= 2 replicas or redundant/non-cluster scaling mode, or record a documented waiver.",
          });
        }
      }

      // 5. ORPHAN_ELEMENT
      if (!connectedIds.has(el.id) && !el.parentElementId && !hasChild.has(el.id)) {
        diagnostics.push({
          id: `orphan_${el.id}`,
          code: "ORPHAN_ELEMENT",
          severity: "warning",
          message: `Element "${el.name}" has no relationships or parent/child links.`,
          entityType: "element",
          entityId: el.id,
          entityKey: el.key,
          suggestion: "Connect this element to related elements or remove it if unused.",
        });
      }

      // 9. MISSING_OWNER_CRITICAL
      if (
        el.kind === "container" &&
        (el.criticality === "critical" || el.criticality === "high") &&
        (!el.owner.trim() || !el.technology.trim())
      ) {
        diagnostics.push({
          id: `owner_${el.id}`,
          code: "MISSING_OWNER_CRITICAL",
          severity: "warning",
          message: `${el.criticality.toUpperCase()} container "${el.name}" is missing owner or technology metadata.`,
          entityType: "element",
          entityId: el.id,
          entityKey: el.key,
          suggestion: "Document the owning team and runtime technology for high/critical containers.",
        });
      }
    }

    // 6. BROKEN_FLOW_REFERENCE
    for (const flow of doc.runtimeFlows) {
      for (const step of flow.steps) {
        const srcMissing = !byId.has(step.sourceElementId);
        const tgtMissing = !byId.has(step.targetElementId);
        const relMissing = step.relationshipId !== null && !relById.has(step.relationshipId);
        if (srcMissing || tgtMissing || relMissing) {
          diagnostics.push({
            id: `flow_ref_${step.id}`,
            code: "BROKEN_FLOW_REFERENCE",
            severity: "error",
            message: `Runtime flow "${flow.name}" step #${step.stepOrder} references a missing element or relationship.`,
            entityType: "flow",
            entityId: flow.id,
            entityKey: flow.key,
            suggestion: "Update or remove the broken step in the Runtime Flows editor.",
          });
        }
      }
    }

    return diagnostics;
  }

  validateWithWaivers(doc: CanonicalSystemDesignDocument): {
    diagnostics: SdDiagnostic[];
    waivedDiagnostics: WaivedSdDiagnostic[];
    summary: SdDiagnosticsSummary;
  } {
    const raw = this.validate(doc);
    const waivers = doc.diagnosticWaivers ?? [];
    if (waivers.length === 0) {
      return {
        diagnostics: raw,
        waivedDiagnostics: [],
        summary: this.summarize(raw, 0),
      };
    }

    const waiverByKey = new Map<string, DiagnosticWaiverRecord>();
    for (const w of waivers) {
      waiverByKey.set(`${w.code}::${w.entityType}::${w.entityId}`, w);
    }

    const active: SdDiagnostic[] = [];
    const waived: WaivedSdDiagnostic[] = [];
    for (const d of raw) {
      const match = waiverByKey.get(`${d.code}::${d.entityType}::${d.entityId}`);
      if (match) {
        waived.push({ diagnostic: d, waiver: match });
      } else {
        active.push(d);
      }
    }

    return {
      diagnostics: active,
      waivedDiagnostics: waived,
      summary: this.summarize(active, waived.length),
    };
  }

  summarize(diagnostics: SdDiagnostic[], waivedCount = 0): SdDiagnosticsSummary {
    let errors = 0;
    let warnings = 0;
    for (const d of diagnostics) {
      if (d.severity === "error") errors++;
      else warnings++;
    }
    return { errors, warnings, waived: waivedCount };
  }
}
