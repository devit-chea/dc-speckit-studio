import crypto from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import { asc, eq } from "drizzle-orm";
import { SD_DATABASE } from "../../common/tokens.js";
import type { SdDatabase } from "../../db/database.js";
import {
  sdAdrElements,
  sdAdrs,
  sdCapacityEstimates,
  sdDiagnosticWaivers,
  sdNfrElements,
  sdNfrs,
} from "../../db/schema.js";
import type {
  AdrRecord,
  AdrStatus,
  CapacityComputedMetrics,
  CapacityEstimateRecord,
  CapacityWorkloadInputs,
  CapacityWorkloadModel,
  DiagnosticWaiverRecord,
  NfrCategory,
  NfrPriority,
  NfrRecord,
  SdDiagnosticCode,
} from "./sd.types.js";
import { CAPACITY_WORKLOAD_MODEL_VALUES } from "./sd.types.js";

export interface GovernanceSlice {
  nfrs: NfrRecord[];
  capacityEstimates: CapacityEstimateRecord[];
  adrs: AdrRecord[];
  diagnosticWaivers?: DiagnosticWaiverRecord[];
}

const VALID_WORKLOAD_MODELS = new Set<string>(CAPACITY_WORKLOAD_MODEL_VALUES);

function makeJoinId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
}

function parseJsonRecord<T extends Record<string, unknown>>(raw: string | null | undefined): T {
  if (!raw) return {} as T;
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as T) : ({} as T);
  } catch {
    return {} as T;
  }
}

@Injectable()
export class SdGovernanceRepository {
  constructor(@Inject(SD_DATABASE) private readonly database: SdDatabase) {}

  loadGovernance(projectId: string): GovernanceSlice {
    const db = this.database.db;

    const nfrRows = db
      .select({
        id: sdNfrs.id,
        key: sdNfrs.key,
        category: sdNfrs.category,
        title: sdNfrs.title,
        targetMetric: sdNfrs.targetMetric,
        priority: sdNfrs.priority,
        rationale: sdNfrs.rationale,
        verificationApproach: sdNfrs.verificationApproach,
        createdAt: sdNfrs.createdAt,
        updatedAt: sdNfrs.updatedAt,
      })
      .from(sdNfrs)
      .where(eq(sdNfrs.projectId, projectId))
      .orderBy(asc(sdNfrs.key))
      .all();

    const nfrLinks = db
      .select({
        nfrId: sdNfrElements.nfrId,
        elementId: sdNfrElements.elementId,
      })
      .from(sdNfrElements)
      .where(eq(sdNfrElements.projectId, projectId))
      .all();

    const nfrLinkMap = new Map<string, string[]>();
    for (const link of nfrLinks) {
      const list = nfrLinkMap.get(link.nfrId) ?? [];
      list.push(link.elementId);
      nfrLinkMap.set(link.nfrId, list);
    }

    const nfrs: NfrRecord[] = nfrRows.map((r) => ({
      ...r,
      category: r.category as NfrCategory,
      priority: r.priority as NfrPriority,
      linkedElementIds: nfrLinkMap.get(r.id) ?? [],
    }));

    const capRows = db
      .select({
        id: sdCapacityEstimates.id,
        key: sdCapacityEstimates.key,
        name: sdCapacityEstimates.name,
        workloadModel: sdCapacityEstimates.workloadModel,
        inputsJson: sdCapacityEstimates.inputsJson,
        computedMetricsJson: sdCapacityEstimates.computedMetricsJson,
        dau: sdCapacityEstimates.dau,
        requestsPerUserPerDay: sdCapacityEstimates.requestsPerUserPerDay,
        readWriteRatio: sdCapacityEstimates.readWriteRatio,
        peakMultiplier: sdCapacityEstimates.peakMultiplier,
        avgRequestKb: sdCapacityEstimates.avgRequestKb,
        avgResponseKb: sdCapacityEstimates.avgResponseKb,
        avgRecordKb: sdCapacityEstimates.avgRecordKb,
        retentionYears: sdCapacityEstimates.retentionYears,
        cacheHotRatio: sdCapacityEstimates.cacheHotRatio,
        computedAvgRps: sdCapacityEstimates.computedAvgRps,
        computedPeakRps: sdCapacityEstimates.computedPeakRps,
        computedIngressMbps: sdCapacityEstimates.computedIngressMbps,
        computedEgressMbps: sdCapacityEstimates.computedEgressMbps,
        computedDailyStorageGb: sdCapacityEstimates.computedDailyStorageGb,
        computedTotalStorageGb: sdCapacityEstimates.computedTotalStorageGb,
        computedCacheGb: sdCapacityEstimates.computedCacheGb,
        notes: sdCapacityEstimates.notes,
        createdAt: sdCapacityEstimates.createdAt,
        updatedAt: sdCapacityEstimates.updatedAt,
      })
      .from(sdCapacityEstimates)
      .where(eq(sdCapacityEstimates.projectId, projectId))
      .orderBy(asc(sdCapacityEstimates.name))
      .all();

    const capacityEstimates: CapacityEstimateRecord[] = capRows.map((r) => {
      const workloadModel: CapacityWorkloadModel = VALID_WORKLOAD_MODELS.has(r.workloadModel)
        ? (r.workloadModel as CapacityWorkloadModel)
        : "user_traffic";
      const parsedInputs = parseJsonRecord<CapacityWorkloadInputs>(r.inputsJson);
      const parsedComputed = parseJsonRecord<CapacityComputedMetrics>(r.computedMetricsJson);
      const inputs: CapacityWorkloadInputs =
        Object.keys(parsedInputs).length > 0
          ? parsedInputs
          : {
              dau: r.dau,
              requestsPerUserPerDay: r.requestsPerUserPerDay,
              readWriteRatio: r.readWriteRatio,
              peakMultiplier: r.peakMultiplier,
              avgRequestKb: r.avgRequestKb,
              avgResponseKb: r.avgResponseKb,
              avgRecordKb: r.avgRecordKb,
              retentionYears: r.retentionYears,
              cacheHotRatio: r.cacheHotRatio,
            };
      const computedMetrics: CapacityComputedMetrics =
        Object.keys(parsedComputed).length > 0
          ? parsedComputed
          : {
              avgRps: r.computedAvgRps,
              peakRps: r.computedPeakRps,
              ingressMbps: r.computedIngressMbps,
              egressMbps: r.computedEgressMbps,
              dailyStorageGb: r.computedDailyStorageGb,
              totalStorageGb: r.computedTotalStorageGb,
              cacheGb: r.computedCacheGb,
            };
      return {
        id: r.id,
        key: r.key,
        name: r.name,
        workloadModel,
        inputs,
        computedMetrics,
        dau: r.dau,
        requestsPerUserPerDay: r.requestsPerUserPerDay,
        readWriteRatio: r.readWriteRatio,
        peakMultiplier: r.peakMultiplier,
        avgRequestKb: r.avgRequestKb,
        avgResponseKb: r.avgResponseKb,
        avgRecordKb: r.avgRecordKb,
        retentionYears: r.retentionYears,
        cacheHotRatio: r.cacheHotRatio,
        computedAvgRps: r.computedAvgRps,
        computedPeakRps: r.computedPeakRps,
        computedIngressMbps: r.computedIngressMbps,
        computedEgressMbps: r.computedEgressMbps,
        computedDailyStorageGb: r.computedDailyStorageGb,
        computedTotalStorageGb: r.computedTotalStorageGb,
        computedCacheGb: r.computedCacheGb,
        notes: r.notes,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
      };
    });

    const adrRows = db
      .select({
        id: sdAdrs.id,
        adrNumber: sdAdrs.adrNumber,
        title: sdAdrs.title,
        status: sdAdrs.status,
        context: sdAdrs.context,
        decision: sdAdrs.decision,
        consequences: sdAdrs.consequences,
        supersededByAdrId: sdAdrs.supersededByAdrId,
        createdAt: sdAdrs.createdAt,
        updatedAt: sdAdrs.updatedAt,
      })
      .from(sdAdrs)
      .where(eq(sdAdrs.projectId, projectId))
      .orderBy(asc(sdAdrs.adrNumber))
      .all();

    const adrLinks = db
      .select({
        adrId: sdAdrElements.adrId,
        elementId: sdAdrElements.elementId,
      })
      .from(sdAdrElements)
      .where(eq(sdAdrElements.projectId, projectId))
      .all();

    const adrLinkMap = new Map<string, string[]>();
    for (const link of adrLinks) {
      const list = adrLinkMap.get(link.adrId) ?? [];
      list.push(link.elementId);
      adrLinkMap.set(link.adrId, list);
    }

    const adrs: AdrRecord[] = adrRows.map((r) => ({
      ...r,
      status: r.status as AdrStatus,
      linkedElementIds: adrLinkMap.get(r.id) ?? [],
    }));

    const waiverRows = db
      .select({
        id: sdDiagnosticWaivers.id,
        code: sdDiagnosticWaivers.code,
        entityType: sdDiagnosticWaivers.entityType,
        entityId: sdDiagnosticWaivers.entityId,
        rationale: sdDiagnosticWaivers.rationale,
        adrId: sdDiagnosticWaivers.adrId,
        createdAt: sdDiagnosticWaivers.createdAt,
        updatedAt: sdDiagnosticWaivers.updatedAt,
      })
      .from(sdDiagnosticWaivers)
      .where(eq(sdDiagnosticWaivers.projectId, projectId))
      .orderBy(asc(sdDiagnosticWaivers.code))
      .all();

    const diagnosticWaivers: DiagnosticWaiverRecord[] = waiverRows.map((w) => ({
      id: w.id,
      code: w.code as SdDiagnosticCode,
      entityType: w.entityType as DiagnosticWaiverRecord["entityType"],
      entityId: w.entityId,
      rationale: w.rationale,
      adrId: w.adrId,
      createdAt: w.createdAt,
      updatedAt: w.updatedAt,
    }));

    return { nfrs, capacityEstimates, adrs, diagnosticWaivers };
  }

  /** Replace governance records & join tables for a project (MUST run inside an active transaction). */
  replaceGovernance(projectId: string, slice: GovernanceSlice, nowIso: string): void {
    const db = this.database.db;

    db.delete(sdDiagnosticWaivers).where(eq(sdDiagnosticWaivers.projectId, projectId)).run();
    db.delete(sdAdrElements).where(eq(sdAdrElements.projectId, projectId)).run();
    db.delete(sdAdrs).where(eq(sdAdrs.projectId, projectId)).run();
    db.delete(sdCapacityEstimates).where(eq(sdCapacityEstimates.projectId, projectId)).run();
    db.delete(sdNfrElements).where(eq(sdNfrElements.projectId, projectId)).run();
    db.delete(sdNfrs).where(eq(sdNfrs.projectId, projectId)).run();

    if (slice.nfrs.length > 0) {
      db.insert(sdNfrs)
        .values(
          slice.nfrs.map((n) => ({
            id: n.id,
            projectId,
            key: n.key,
            category: n.category,
            title: n.title,
            targetMetric: n.targetMetric,
            priority: n.priority,
            rationale: n.rationale,
            verificationApproach: n.verificationApproach,
            createdAt: n.createdAt || nowIso,
            updatedAt: n.updatedAt || nowIso,
          })),
        )
        .run();

      const nfrLinkValues = slice.nfrs.flatMap((n) =>
        [...new Set(n.linkedElementIds)].map((elementId) => ({
          id: makeJoinId("nfrel"),
          projectId,
          nfrId: n.id,
          elementId,
          createdAt: nowIso,
          updatedAt: nowIso,
        })),
      );
      if (nfrLinkValues.length > 0) {
        db.insert(sdNfrElements).values(nfrLinkValues).run();
      }
    }

    if (slice.capacityEstimates.length > 0) {
      db.insert(sdCapacityEstimates)
        .values(
          slice.capacityEstimates.map((c) => ({
            id: c.id,
            projectId,
            key: c.key,
            name: c.name,
            workloadModel: c.workloadModel ?? "user_traffic",
            inputsJson: JSON.stringify(c.inputs ?? {}),
            computedMetricsJson: JSON.stringify(c.computedMetrics ?? {}),
            dau: c.dau ?? 0,
            requestsPerUserPerDay: c.requestsPerUserPerDay ?? 0,
            readWriteRatio: c.readWriteRatio ?? "10:1",
            peakMultiplier: c.peakMultiplier ?? 1,
            avgRequestKb: c.avgRequestKb ?? 0,
            avgResponseKb: c.avgResponseKb ?? 0,
            avgRecordKb: c.avgRecordKb ?? 0,
            retentionYears: c.retentionYears ?? 0,
            cacheHotRatio: c.cacheHotRatio ?? 0,
            computedAvgRps: c.computedAvgRps ?? 0,
            computedPeakRps: c.computedPeakRps ?? 0,
            computedIngressMbps: c.computedIngressMbps ?? 0,
            computedEgressMbps: c.computedEgressMbps ?? 0,
            computedDailyStorageGb: c.computedDailyStorageGb ?? 0,
            computedTotalStorageGb: c.computedTotalStorageGb ?? 0,
            computedCacheGb: c.computedCacheGb ?? 0,
            notes: c.notes ?? "",
            createdAt: c.createdAt || nowIso,
            updatedAt: c.updatedAt || nowIso,
          })),
        )
        .run();
    }

    if (slice.adrs.length > 0) {
      db.insert(sdAdrs)
        .values(
          slice.adrs.map((a) => ({
            id: a.id,
            projectId,
            adrNumber: a.adrNumber,
            title: a.title,
            status: a.status,
            context: a.context,
            decision: a.decision,
            consequences: a.consequences,
            supersededByAdrId: null,
            createdAt: a.createdAt || nowIso,
            updatedAt: a.updatedAt || nowIso,
          })),
        )
        .run();
      for (const a of slice.adrs) {
        if (a.supersededByAdrId) {
          db.update(sdAdrs)
            .set({ supersededByAdrId: a.supersededByAdrId })
            .where(eq(sdAdrs.id, a.id))
            .run();
        }
      }
      const adrLinkValues = slice.adrs.flatMap((a) =>
        [...new Set(a.linkedElementIds)].map((elementId) => ({
          id: makeJoinId("adrel"),
          projectId,
          adrId: a.id,
          elementId,
          createdAt: nowIso,
          updatedAt: nowIso,
        })),
      );
      if (adrLinkValues.length > 0) {
        db.insert(sdAdrElements).values(adrLinkValues).run();
      }
    }

    const waivers = slice.diagnosticWaivers ?? [];
    if (waivers.length > 0) {
      const validAdrIds = new Set(slice.adrs.map((a) => a.id));
      db.insert(sdDiagnosticWaivers)
        .values(
          waivers.map((w) => ({
            id: w.id,
            projectId,
            code: w.code,
            entityType: w.entityType,
            entityId: w.entityId,
            rationale: w.rationale,
            adrId: w.adrId && validAdrIds.has(w.adrId) ? w.adrId : null,
            createdAt: w.createdAt || nowIso,
            updatedAt: w.updatedAt || nowIso,
          })),
        )
        .run();
    }
  }
}
