import type {
  AdrStatus,
  CanonicalSystemDesignDocument,
  CapacityWorkloadInputs,
  CapacityWorkloadModel,
  CommunicationMode,
  CriticalityTier,
  DataClassification,
  DeploymentNodeKind,
  ElementKind,
  ElementSubtype,
  NfrCategory,
  NfrPriority,
  ScalingMode,
  SdDiagnosticCode,
  SdImportPreview,
  SecurityTier,
  SystemDesignMutationOp,
  SystemProfile,
} from "../sd.types.js";

function q(value: string): string {
  return JSON.stringify(value);
}

/** Deterministic Structurizr/LikeC4-inspired Architecture DSL (.sdsl) exporter. */
export function exportDsl(doc: CanonicalSystemDesignDocument): string {
  const lines: string[] = [];
  const elKey = new Map(doc.elements.map((e) => [e.id, e.key]));
  const bcKey = new Map(doc.boundedContexts.map((b) => [b.id, b.key]));
  const tbKey = new Map(doc.trustBoundaries.map((t) => [t.id, t.key]));
  const dnKey = new Map(doc.deploymentNodes.map((n) => [n.id, n.key]));

  lines.push(`workspace ${q(doc.name)} {`);
  if (doc.description) lines.push(`  description ${q(doc.description)}`);
  const profiles = doc.profiles ?? [];
  if (profiles.length > 0) lines.push(`  profiles ${profiles.join(",")}`);
  lines.push("");

  if (doc.boundedContexts.length > 0) {
    lines.push("  // Bounded Contexts");
    for (const bc of doc.boundedContexts) {
      lines.push(
        `  boundedContext ${bc.key} ${q(bc.name)} owner=${q(bc.owner)} color=${q(bc.colorToken)}`,
      );
    }
    lines.push("");
  }

  if (doc.trustBoundaries.length > 0) {
    lines.push("  // Trust Boundaries");
    for (const tb of doc.trustBoundaries) {
      lines.push(
        `  trustBoundary ${tb.key} ${q(tb.name)} tier=${tb.securityTier} color=${q(tb.colorToken)}`,
      );
    }
    lines.push("");
  }

  if (doc.elements.length > 0) {
    lines.push("  // Elements");
    for (const el of doc.elements) {
      const attrs: string[] = [
        `kind=${el.kind}`,
        `subtype=${el.subtype}`,
        `criticality=${el.criticality}`,
      ];
      if (el.customStereotype) attrs.push(`stereotype=${q(el.customStereotype)}`);
      if (el.parentElementId && elKey.has(el.parentElementId)) attrs.push(`parent=${elKey.get(el.parentElementId)}`);
      if (el.boundedContextId && bcKey.has(el.boundedContextId)) attrs.push(`context=${bcKey.get(el.boundedContextId)}`);
      if (el.trustBoundaryId && tbKey.has(el.trustBoundaryId)) attrs.push(`boundary=${tbKey.get(el.trustBoundaryId)}`);
      if (el.technology) attrs.push(`tech=${q(el.technology)}`);
      if (el.owner) attrs.push(`owner=${q(el.owner)}`);
      if (el.responsibility) attrs.push(`responsibility=${q(el.responsibility)}`);
      lines.push(`  element ${el.key} ${q(el.name)} ${attrs.join(" ")}`);
    }
    lines.push("");
  }

  if (doc.relationships.length > 0) {
    lines.push("  // Relationships");
    for (const rel of doc.relationships) {
      const src = elKey.get(rel.sourceElementId);
      const tgt = elKey.get(rel.targetElementId);
      if (!src || !tgt) continue;
      const attrs: string[] = [`mode=${rel.communicationMode}`];
      if (rel.protocol) attrs.push(`protocol=${q(rel.protocol)}`);
      if (rel.authMechanism) attrs.push(`auth=${q(rel.authMechanism)}`);
      if (rel.encryptionNote) attrs.push(`encryption=${q(rel.encryptionNote)}`);
      if (rel.dataClassification && rel.dataClassification !== "internal") attrs.push(`classification=${rel.dataClassification}`);
      lines.push(`  rel ${rel.key} ${src} -> ${tgt} ${q(rel.label)} ${attrs.join(" ")}`);
    }
    lines.push("");
  }

  if (doc.deploymentNodes.length > 0) {
    lines.push("  // Deployment Topology");
    for (const dn of doc.deploymentNodes) {
      const attrs = [`kind=${dn.nodeKind}`, `env=${q(dn.environment)}`];
      if (dn.parentNodeId && dnKey.has(dn.parentNodeId)) attrs.push(`parent=${dnKey.get(dn.parentNodeId)}`);
      if (dn.technology) attrs.push(`tech=${q(dn.technology)}`);
      lines.push(`  deploymentNode ${dn.key} ${q(dn.name)} ${attrs.join(" ")}`);
    }
    for (const pl of doc.deploymentPlacements) {
      const d = dnKey.get(pl.deploymentNodeId);
      const e = elKey.get(pl.elementId);
      if (d && e) lines.push(`  place ${e} on ${d} replicas=${pl.replicas} scaling=${pl.scalingMode}`);
    }
    lines.push("");
  }

  if (doc.runtimeFlows.length > 0) {
    lines.push("  // Runtime Flows");
    for (const fl of doc.runtimeFlows) {
      lines.push(`  flow ${fl.key} ${q(fl.name)} {`);
      for (const st of fl.steps) {
        const src = elKey.get(st.sourceElementId) ?? st.sourceElementId;
        const tgt = elKey.get(st.targetElementId) ?? st.targetElementId;
        lines.push(`    step ${st.stepOrder} ${src} -> ${tgt} ${q(st.description)} type=${st.stepType}`);
      }
      lines.push("  }");
    }
    lines.push("");
  }

  if (doc.nfrs.length > 0) {
    lines.push("  // Non-Functional Requirements");
    for (const nfr of doc.nfrs) {
      lines.push(`  nfr ${nfr.key} ${q(nfr.title)} category=${nfr.category} target=${q(nfr.targetMetric)} priority=${nfr.priority}`);
    }
    lines.push("");
  }

  if (doc.capacityEstimates.length > 0) {
    lines.push("  // Capacity Estimates");
    for (const cap of doc.capacityEstimates) {
      const attrs: string[] = [`model=${cap.workloadModel ?? "user_traffic"}`];
      for (const [k, v] of Object.entries(cap.inputs ?? {})) {
        attrs.push(typeof v === "string" ? `${k}=${q(v)}` : `${k}=${v}`);
      }
      lines.push(`  capacity ${cap.key} ${q(cap.name)} ${attrs.join(" ")}`);
    }
    lines.push("");
  }

  if (doc.adrs.length > 0) {
    lines.push("  // Architecture Decision Records");
    for (const adr of doc.adrs) {
      lines.push(`  adr ${adr.adrNumber} ${q(adr.title)} status=${adr.status}`);
    }
    lines.push("");
  }

  const waivers = doc.diagnosticWaivers ?? [];
  if (waivers.length > 0) {
    const relKey = new Map(doc.relationships.map((r) => [r.id, r.key]));
    const flKey = new Map(doc.runtimeFlows.map((f) => [f.id, f.key]));
    const adrNum = new Map(doc.adrs.map((a) => [a.id, a.adrNumber]));
    lines.push("  // Reviewed Diagnostic Waivers");
    for (const w of waivers) {
      const target =
        w.entityType === "element"
          ? (elKey.get(w.entityId) ?? w.entityId)
          : w.entityType === "relationship"
            ? (relKey.get(w.entityId) ?? w.entityId)
            : w.entityType === "flow"
              ? (flKey.get(w.entityId) ?? w.entityId)
              : w.entityType === "deployment_node"
                ? (dnKey.get(w.entityId) ?? w.entityId)
                : String(adrNum.get(w.entityId) ?? w.entityId);
      const adrAttr = w.adrId && adrNum.has(w.adrId) ? ` adr=${adrNum.get(w.adrId)}` : "";
      lines.push(`  waive ${w.code} ${w.entityType} ${target} rationale=${q(w.rationale)}${adrAttr}`);
    }
  }

  lines.push("}");
  return `${lines.join("\n")}\n`;
}

function parseAttrs(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const re = /([a-zA-Z_][a-zA-Z0-9_]*)=("(?:[^"\\]|\\.)*"|[^\s]+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(raw)) !== null) {
    const val = m[2]!;
    attrs[m[1]!] = val.startsWith('"') ? (JSON.parse(val) as string) : val;
  }
  return attrs;
}

/** Deterministic offline `.sdsl` parser producing previewable mutation operations + skipped statements. */
export function parseDslImport(content: string): SdImportPreview {
  const ops: SystemDesignMutationOp[] = [];
  const skippedStatements: string[] = [];
  const warnings: string[] = [];
  let elements = 0;
  let relationships = 0;
  let flows = 0;
  let nfrs = 0;
  let adrs = 0;

  let activeFlow: { key: string; name: string; steps: NonNullable<Extract<SystemDesignMutationOp, { op: "create_flow" }>["steps"]> } | null = null;

  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("//") || line.startsWith("#") || line.startsWith("workspace ") || line.startsWith("description ")) {
      continue;
    }
    if (line === "}") {
      if (activeFlow) {
        ops.push({ op: "create_flow", key: activeFlow.key, name: activeFlow.name, steps: activeFlow.steps });
        flows++;
        activeFlow = null;
      }
      continue;
    }

    if (activeFlow) {
      const stepMatch = /^step\s+(\d+)\s+([a-z0-9_-]+)\s*->\s*([a-z0-9_-]+)\s+"((?:[^"\\]|\\.)*)"(.*)$/.exec(line);
      if (stepMatch) {
        const attrs = parseAttrs(stepMatch[5] ?? "");
        activeFlow.steps.push({
          stepOrder: Number(stepMatch[1]),
          sourceKeyOrId: stepMatch[2]!,
          targetKeyOrId: stepMatch[3]!,
          description: JSON.parse(`"${stepMatch[4]!}"`) as string,
          stepType: (attrs.type as "sequential" | "branch" | "parallel" | "async") || "sequential",
        });
      } else {
        skippedStatements.push(line);
      }
      continue;
    }

    let m: RegExpExecArray | null;
    if ((m = /^profiles\s+([a-z0-9_,-]+)$/.exec(line))) {
      const profiles = m[1]!
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean) as SystemProfile[];
      ops.push({ op: "update_project_profiles", profiles });
    } else if ((m = /^boundedContext\s+([a-z0-9_-]+)\s+"((?:[^"\\]|\\.)*)"(.*)$/.exec(line))) {
      const attrs = parseAttrs(m[3] ?? "");
      ops.push({
        op: "create_bounded_context",
        key: m[1]!,
        name: JSON.parse(`"${m[2]!}"`) as string,
        owner: attrs.owner ?? "",
        colorToken: attrs.color ?? "blue",
      });
    } else if ((m = /^trustBoundary\s+([a-z0-9_-]+)\s+"((?:[^"\\]|\\.)*)"(.*)$/.exec(line))) {
      const attrs = parseAttrs(m[3] ?? "");
      ops.push({
        op: "create_trust_boundary",
        key: m[1]!,
        name: JSON.parse(`"${m[2]!}"`) as string,
        securityTier: (attrs.tier as SecurityTier) || "internal",
        colorToken: attrs.color ?? "amber",
      });
    } else if ((m = /^element\s+([a-z0-9_-]+)\s+"((?:[^"\\]|\\.)*)"(.*)$/.exec(line))) {
      const attrs = parseAttrs(m[3] ?? "");
      ops.push({
        op: "create_element",
        key: m[1]!,
        name: JSON.parse(`"${m[2]!}"`) as string,
        kind: (attrs.kind as ElementKind) || "container",
        subtype: (attrs.subtype as ElementSubtype) || undefined,
        ...(attrs.stereotype ? { customStereotype: attrs.stereotype } : {}),
        parentKeyOrId: attrs.parent || null,
        boundedContextKeyOrId: attrs.context || null,
        trustBoundaryKeyOrId: attrs.boundary || null,
        technology: attrs.tech ?? "",
        owner: attrs.owner ?? "",
        responsibility: attrs.responsibility ?? "",
        criticality: (attrs.criticality as CriticalityTier) || "medium",
      });
      elements++;
    } else if ((m = /^rel\s+([a-z0-9_-]+)\s+([a-z0-9_-]+)\s*->\s*([a-z0-9_-]+)\s+"((?:[^"\\]|\\.)*)"(.*)$/.exec(line))) {
      const attrs = parseAttrs(m[5] ?? "");
      ops.push({
        op: "create_relationship",
        key: m[1]!,
        sourceKeyOrId: m[2]!,
        targetKeyOrId: m[3]!,
        label: JSON.parse(`"${m[4]!}"`) as string,
        communicationMode: (attrs.mode as CommunicationMode) || "sync",
        protocol: attrs.protocol ?? "",
        authMechanism: attrs.auth ?? "",
        encryptionNote: attrs.encryption ?? "",
        ...(attrs.classification ? { dataClassification: attrs.classification as DataClassification } : {}),
      });
      relationships++;
    } else if ((m = /^deploymentNode\s+([a-z0-9_-]+)\s+"((?:[^"\\]|\\.)*)"(.*)$/.exec(line))) {
      const attrs = parseAttrs(m[3] ?? "");
      ops.push({
        op: "create_deployment_node",
        key: m[1]!,
        name: JSON.parse(`"${m[2]!}"`) as string,
        nodeKind: (attrs.kind as DeploymentNodeKind) || "cluster",
        environment: attrs.env ?? "production",
        parentNodeKeyOrId: attrs.parent || null,
        technology: attrs.tech ?? "",
      });
    } else if ((m = /^place\s+([a-z0-9_-]+)\s+on\s+([a-z0-9_-]+)(.*)$/.exec(line))) {
      const attrs = parseAttrs(m[3] ?? "");
      ops.push({
        op: "upsert_deployment_placement",
        elementKeyOrId: m[1]!,
        deploymentNodeKeyOrId: m[2]!,
        replicas: attrs.replicas ? Number(attrs.replicas) : 1,
        scalingMode: (attrs.scaling as ScalingMode) || "fixed",
      });
    } else if ((m = /^capacity\s+([a-z0-9_-]+)\s+"((?:[^"\\]|\\.)*)"(.*)$/.exec(line))) {
      const attrs = parseAttrs(m[3] ?? "");
      const model = (attrs.model as CapacityWorkloadModel) || "user_traffic";
      const inputs: CapacityWorkloadInputs = {};
      for (const [k, v] of Object.entries(attrs)) {
        if (k === "model") continue;
        const n = Number(v);
        inputs[k] = Number.isFinite(n) && v.trim() !== "" && !v.includes(":") ? n : v;
      }
      ops.push({
        op: "upsert_capacity_estimate",
        key: m[1]!,
        name: JSON.parse(`"${m[2]!}"`) as string,
        workloadModel: model,
        inputs,
      });
    } else if ((m = /^waive\s+([A-Z0-9_]+)\s+([a-z_]+)\s+([a-z0-9_-]+)(.*)$/.exec(line))) {
      const attrs = parseAttrs(m[4] ?? "");
      ops.push({
        op: "upsert_diagnostic_waiver",
        code: m[1]! as SdDiagnosticCode,
        entityType: m[2]! as "element" | "relationship" | "flow" | "adr" | "deployment_node",
        entityKeyOrId: m[3]!,
        rationale: attrs.rationale || "Reviewed waiver",
        adrIdOrNumber: attrs.adr ? Number(attrs.adr) : null,
      });
    } else if ((m = /^flow\s+([a-z0-9_-]+)\s+"((?:[^"\\]|\\.)*)"\s*\{$/.exec(line))) {
      activeFlow = { key: m[1]!, name: JSON.parse(`"${m[2]!}"`) as string, steps: [] };
    } else if ((m = /^nfr\s+([a-z0-9_-]+)\s+"((?:[^"\\]|\\.)*)"(.*)$/.exec(line))) {
      const attrs = parseAttrs(m[3] ?? "");
      ops.push({
        op: "create_nfr",
        key: m[1]!,
        title: JSON.parse(`"${m[2]!}"`) as string,
        category: (attrs.category as NfrCategory) || "availability",
        targetMetric: attrs.target || "TBD",
        priority: (attrs.priority as NfrPriority) || "must",
      });
      nfrs++;
    } else if ((m = /^adr\s+(\d+)\s+"((?:[^"\\]|\\.)*)"(.*)$/.exec(line))) {
      const attrs = parseAttrs(m[3] ?? "");
      ops.push({
        op: "create_adr",
        adrNumber: Number(m[1]),
        title: JSON.parse(`"${m[2]!}"`) as string,
        status: (attrs.status as AdrStatus) || "proposed",
      });
      adrs++;
    } else {
      skippedStatements.push(line);
    }
  }

  if (skippedStatements.length > 0) {
    warnings.push(`${skippedStatements.length} unrecognized statement(s) were skipped.`);
  }

  return {
    format: "sdsl",
    operations: ops,
    summary: { elements, relationships, flows, nfrs, adrs },
    skippedStatements,
    warnings,
  };
}
