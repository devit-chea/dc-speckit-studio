import type { CanonicalSystemDesignDocument, SdDiagnostic } from "../sd.types.js";
import { exportMermaid } from "./mermaid-codec.js";

/** Exports a publication-ready Markdown Technical Design Document (RFC). */
export function exportMarkdownRfc(doc: CanonicalSystemDesignDocument, diagnostics: SdDiagnostic[] = []): string {
  const elById = new Map(doc.elements.map((e) => [e.id, e]));
  const lines: string[] = [];

  lines.push(`# Technical Design Document (RFC): ${doc.name}`);
  lines.push("");
  const profiles = doc.profiles ?? [];
  const profilesNote = profiles.length > 0 ? ` | Profiles: \`${profiles.join(", ")}\`` : "";
  lines.push(`> Revision: \`${doc.revision}\`${profilesNote} | Elements: \`${doc.elements.length}\` | Relationships: \`${doc.relationships.length}\` | Runtime Flows: \`${doc.runtimeFlows.length}\` | ADRs: \`${doc.adrs.length}\``);
  lines.push("");
  if (doc.description) {
    lines.push("## 1. Overview & Scope");
    lines.push("");
    lines.push(doc.description);
    lines.push("");
  }

  lines.push("## 2. Architecture Diagram");
  lines.push("");
  lines.push("```mermaid");
  lines.push(exportMermaid(doc).trimEnd());
  lines.push("```");
  lines.push("");

  lines.push("## 3. Canonical Architecture Catalog");
  lines.push("");
  if (doc.elements.length === 0) {
    lines.push("_No architecture elements modeled yet._");
  } else {
    lines.push("| Key | Name | Kind / Subtype | Technology | Criticality | Owner | Responsibility |");
    lines.push("| --- | --- | --- | --- | --- | --- | --- |");
    for (const el of doc.elements) {
      const kind = el.customStereotype
        ? `${el.kind} «${el.customStereotype}»`
        : el.subtype !== "default"
          ? `${el.kind}:${el.subtype}`
          : el.kind;
      lines.push(
        `| \`${el.key}\` | ${el.name} | ${kind} | ${el.technology || "—"} | ${el.criticality} | ${el.owner || "—"} | ${el.responsibility || "—"} |`,
      );
    }
  }
  lines.push("");

  if (doc.relationships.length > 0) {
    lines.push("### Relationships & Protocols");
    lines.push("");
    lines.push("| Source | Target | Label | Mode | Protocol | Auth / Encryption | Data Class |");
    lines.push("| --- | --- | --- | --- | --- | --- | --- |");
    for (const rel of doc.relationships) {
      const src = elById.get(rel.sourceElementId)?.name ?? rel.sourceElementId;
      const tgt = elById.get(rel.targetElementId)?.name ?? rel.targetElementId;
      const sec = [rel.authMechanism, rel.encryptionNote].filter(Boolean).join(" / ") || "—";
      lines.push(
        `| ${src} | ${tgt} | ${rel.label} | ${rel.communicationMode} | ${rel.protocol || "—"} | ${sec} | ${rel.dataClassification} |`,
      );
    }
    lines.push("");
  }

  if (doc.runtimeFlows.length > 0) {
    lines.push("## 4. Runtime Flows");
    lines.push("");
    for (const fl of doc.runtimeFlows) {
      lines.push(`### ${fl.name} (\`${fl.key}\`)`);
      if (fl.description) lines.push(fl.description);
      lines.push("");
      lines.push("| Step | Type | Source | Target | Description | Payload / Failure Handling |");
      lines.push("| --- | --- | --- | --- | --- | --- |");
      for (const st of fl.steps) {
        const src = elById.get(st.sourceElementId)?.name ?? st.sourceElementId;
        const tgt = elById.get(st.targetElementId)?.name ?? st.targetElementId;
        const extra = [st.payloadSummary, st.failureModeNote].filter(Boolean).join(" · ") || "—";
        lines.push(`| ${st.stepLabel || st.stepOrder} | ${st.stepType} | ${src} | ${tgt} | ${st.description} | ${extra} |`);
      }
      lines.push("");
    }
  }

  if (doc.nfrs.length > 0) {
    lines.push("## 5. Non-Functional Requirements (NFRs)");
    lines.push("");
    lines.push("| Key | Category | Priority | Title | Target Metric | Verification |");
    lines.push("| --- | --- | --- | --- | --- | --- |");
    for (const nfr of doc.nfrs) {
      lines.push(
        `| \`${nfr.key}\` | ${nfr.category} | ${nfr.priority.toUpperCase()} | ${nfr.title} | ${nfr.targetMetric} | ${nfr.verificationApproach || "—"} |`,
      );
    }
    lines.push("");
  }

  if (doc.capacityEstimates.length > 0) {
    lines.push("## 6. Capacity & Sizing Estimates");
    lines.push("");
    lines.push("| Workload | Model | Key Derived Metrics |");
    lines.push("| --- | --- | --- |");
    for (const cap of doc.capacityEstimates) {
      const model = cap.workloadModel ?? "user_traffic";
      const metrics = Object.entries(cap.computedMetrics ?? {})
        .map(([k, v]) => `${k}: ${v}`)
        .join(" · ");
      const fallback = `Avg ${cap.computedAvgRps} RPS · Peak ${cap.computedPeakRps} RPS · Storage ${cap.computedTotalStorageGb} GB`;
      lines.push(`| ${cap.name} | \`${model}\` | ${metrics || fallback} |`);
    }
    lines.push("");
  }

  if (doc.adrs.length > 0) {
    lines.push("## 7. Architecture Decision Records (ADRs)");
    lines.push("");
    for (const adr of doc.adrs) {
      const code = `ADR-${String(adr.adrNumber).padStart(3, "0")}`;
      lines.push(`### ${code}: ${adr.title} (${adr.status.toUpperCase()})`);
      if (adr.context) lines.push(`- **Context**: ${adr.context}`);
      if (adr.decision) lines.push(`- **Decision**: ${adr.decision}`);
      if (adr.consequences) lines.push(`- **Consequences**: ${adr.consequences}`);
      lines.push("");
    }
  }

  if (diagnostics.length > 0) {
    lines.push("## 8. Architecture Diagnostics Summary");
    lines.push("");
    for (const d of diagnostics) {
      lines.push(`- **[${d.severity.toUpperCase()} · ${d.code}]** ${d.message} _(${d.suggestion})_`);
    }
    lines.push("");
  }

  const waivers = doc.diagnosticWaivers ?? [];
  if (waivers.length > 0) {
    const adrById = new Map(doc.adrs.map((a) => [a.id, `ADR-${String(a.adrNumber).padStart(3, "0")}`]));
    lines.push("## 9. Reviewed Diagnostic Waivers");
    lines.push("");
    lines.push("| Rule | Entity Type | Target | Rationale | Linked ADR |");
    lines.push("| --- | --- | --- | --- | --- |");
    for (const w of waivers) {
      const target = elById.get(w.entityId)?.name ?? w.entityKey ?? w.entityId;
      const adr = w.adrId ? (adrById.get(w.adrId) ?? w.adrId) : "—";
      lines.push(`| \`${w.code}\` | ${w.entityType} | ${target} | ${w.rationale} | ${adr} |`);
    }
    lines.push("");
  }

  return `${lines.join("\n").trimEnd()}\n`;
}
