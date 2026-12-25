import crypto from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import { and, desc, eq } from "drizzle-orm";
import { AuditLogService } from "../../common/audit-log.service.js";
import { badRequest, notFound } from "../../common/errors.js";
import { SD_DATABASE } from "../../common/tokens.js";
import type { SdDatabase } from "../../db/database.js";
import { sdSnapshots } from "../../db/schema.js";
import { SdModelService } from "./sd-model.service.js";
import { SdProjectRepository } from "./sd-project.repository.js";
import type { CanonicalSystemDesignDocument, SdSnapshotSummary, SdStructuralDiff } from "./sd.types.js";

function diffByKey<T extends { key: string }>(
  fromList: T[],
  toList: T[],
  fingerprint: (x: T) => string,
): { added: string[]; removed: string[]; modified: string[] } {
  const fromMap = new Map(fromList.map((x) => [x.key, fingerprint(x)]));
  const toMap = new Map(toList.map((x) => [x.key, fingerprint(x)]));
  const added: string[] = [];
  const removed: string[] = [];
  const modified: string[] = [];
  for (const [k, fp] of toMap) {
    if (!fromMap.has(k)) added.push(k);
    else if (fromMap.get(k) !== fp) modified.push(k);
  }
  for (const k of fromMap.keys()) {
    if (!toMap.has(k)) removed.push(k);
  }
  return { added: added.sort(), removed: removed.sort(), modified: modified.sort() };
}

@Injectable()
export class SdSnapshotService {
  constructor(
    @Inject(SD_DATABASE) private readonly database: SdDatabase,
    @Inject(SdProjectRepository) private readonly projects: SdProjectRepository,
    @Inject(SdModelService) private readonly modelService: SdModelService,
    @Inject(AuditLogService) private readonly audit: AuditLogService,
  ) {}

  private ensureProject(projectId: string): void {
    if (!this.projects.findRowById(projectId)) {
      throw notFound("project_not_found", `System Design project "${projectId}" not found.`);
    }
  }

  list(projectId: string): SdSnapshotSummary[] {
    this.ensureProject(projectId);
    return this.database.db
      .select({
        id: sdSnapshots.id,
        projectId: sdSnapshots.projectId,
        revision: sdSnapshots.revision,
        label: sdSnapshots.label,
        author: sdSnapshots.author,
        createdAt: sdSnapshots.createdAt,
        updatedAt: sdSnapshots.updatedAt,
      })
      .from(sdSnapshots)
      .where(eq(sdSnapshots.projectId, projectId))
      .orderBy(desc(sdSnapshots.createdAt))
      .all()
      .map((r) => ({ ...r, author: r.author as "user" | "agent" }));
  }

  create(projectId: string, input: { label: string; author?: "user" | "agent" }): SdSnapshotSummary {
    const doc = this.modelService.loadDocument(projectId);
    const nowIso = new Date().toISOString();
    const id = `snap_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
    const author = input.author ?? "user";
    this.database.db
      .insert(sdSnapshots)
      .values({
        id,
        projectId,
        revision: doc.revision,
        label: input.label,
        author,
        documentJson: JSON.stringify(doc),
        createdAt: nowIso,
        updatedAt: nowIso,
      })
      .run();
    this.audit.record("snapshot.created", { projectId, snapshotId: id, revision: doc.revision });
    return {
      id,
      projectId,
      revision: doc.revision,
      label: input.label,
      author,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  }

  private loadSnapshotDoc(projectId: string, snapshotId: string): { label: string; doc: CanonicalSystemDesignDocument } {
    if (snapshotId === "current") {
      return { label: "Current Working State", doc: this.modelService.loadDocument(projectId) };
    }
    const row = this.database.db
      .select({
        label: sdSnapshots.label,
        documentJson: sdSnapshots.documentJson,
      })
      .from(sdSnapshots)
      .where(and(eq(sdSnapshots.projectId, projectId), eq(sdSnapshots.id, snapshotId)))
      .get();
    if (!row) throw notFound("snapshot_not_found", `Snapshot "${snapshotId}" not found.`);
    const parsed = JSON.parse(row.documentJson) as CanonicalSystemDesignDocument;
    return {
      label: row.label,
      doc: {
        ...parsed,
        profiles: Array.isArray(parsed.profiles) ? parsed.profiles : [],
        diagnosticWaivers: Array.isArray(parsed.diagnosticWaivers) ? parsed.diagnosticWaivers : [],
        elements: (parsed.elements ?? []).map((e) => ({ ...e, customStereotype: e.customStereotype ?? "" })),
      },
    };
  }

  diff(projectId: string, fromId: string, toId = "current"): SdStructuralDiff {
    this.ensureProject(projectId);
    const from = this.loadSnapshotDoc(projectId, fromId);
    const to = this.loadSnapshotDoc(projectId, toId);

    const fromAdrMap = new Map(from.doc.adrs.map((a) => [a.adrNumber, JSON.stringify({ ...a, createdAt: "", updatedAt: "" })]));
    const toAdrMap = new Map(to.doc.adrs.map((a) => [a.adrNumber, JSON.stringify({ ...a, createdAt: "", updatedAt: "" })]));
    const adrAdded: number[] = [];
    const adrRemoved: number[] = [];
    const adrModified: number[] = [];
    for (const [num, fp] of toAdrMap) {
      if (!fromAdrMap.has(num)) adrAdded.push(num);
      else if (fromAdrMap.get(num) !== fp) adrModified.push(num);
    }
    for (const num of fromAdrMap.keys()) {
      if (!toAdrMap.has(num)) adrRemoved.push(num);
    }

    return {
      fromLabel: from.label,
      toLabel: to.label,
      elements: diffByKey(from.doc.elements, to.doc.elements, (e) =>
        JSON.stringify([e.name, e.kind, e.subtype, e.technology, e.responsibility, e.owner, e.criticality, e.tags]),
      ),
      relationships: diffByKey(from.doc.relationships, to.doc.relationships, (r) =>
        JSON.stringify([r.label, r.communicationMode, r.protocol, r.authMechanism, r.encryptionNote, r.dataClassification]),
      ),
      flows: diffByKey(from.doc.runtimeFlows, to.doc.runtimeFlows, (f) =>
        JSON.stringify([f.name, f.description, f.steps.map((s) => [s.stepOrder, s.description, s.stepType])]),
      ),
      nfrs: diffByKey(from.doc.nfrs, to.doc.nfrs, (n) =>
        JSON.stringify([n.category, n.title, n.targetMetric, n.priority]),
      ),
      capacityEstimates: diffByKey(from.doc.capacityEstimates, to.doc.capacityEstimates, (c) =>
        JSON.stringify([c.name, c.dau, c.requestsPerUserPerDay, c.peakMultiplier, c.computedPeakRps]),
      ),
      adrs: {
        added: adrAdded.sort((a, b) => a - b),
        removed: adrRemoved.sort((a, b) => a - b),
        modified: adrModified.sort((a, b) => a - b),
      },
    };
  }

  restore(
    projectId: string,
    snapshotId: string,
    confirm: boolean,
  ): { revision: number; model: CanonicalSystemDesignDocument } {
    if (!confirm) {
      throw badRequest(
        "confirmation_required",
        "Restoring a snapshot overwrites the current working model. Pass confirm=true to proceed.",
      );
    }
    const current = this.modelService.loadDocument(projectId);
    const snap = this.loadSnapshotDoc(projectId, snapshotId);
    // Auto-checkpoint current state before restoring so no work is ever irreversibly lost
    this.create(projectId, { label: `Pre-restore checkpoint (rev ${current.revision})`, author: "user" });
    const result = this.modelService.saveDocumentTransactional(projectId, current.revision, snap.doc);
    this.audit.record("snapshot.restored", { projectId, snapshotId, newRevision: result.revision });
    return result;
  }
}
