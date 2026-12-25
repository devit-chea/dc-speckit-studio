import { Injectable } from "@nestjs/common";
import type {
  CapacityComputedMetrics,
  CapacityWorkloadInputs,
  CapacityWorkloadModel,
} from "./sd.types.js";

export interface CapacityInputs {
  dau: number;
  requestsPerUserPerDay: number;
  readWriteRatio: string;
  peakMultiplier: number;
  avgRequestKb: number;
  avgResponseKb: number;
  avgRecordKb: number;
  retentionYears: number;
  cacheHotRatio: number;
}

export interface ComputedCapacityMetrics {
  computedAvgRps: number;
  computedPeakRps: number;
  computedIngressMbps: number;
  computedEgressMbps: number;
  computedDailyStorageGb: number;
  computedTotalStorageGb: number;
  computedCacheGb: number;
}

export interface MultiModelCapacityResult {
  workloadModel: CapacityWorkloadModel;
  inputs: CapacityWorkloadInputs;
  computedMetrics: CapacityComputedMetrics;
  legacyInputs: CapacityInputs;
  legacyComputed: ComputedCapacityMetrics;
}

function round2(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100) / 100;
}

function num(raw: unknown, fallback: number, min = 0): number {
  const n = typeof raw === "number" ? raw : typeof raw === "string" ? Number(raw) : NaN;
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, n);
}

/** Parses ratios like "10:1", "80:20", or "1:1" into the write share in [0, 1]. Defaults to 1/11 on malformed input. */
export function parseWriteShare(readWriteRatio: string): number {
  const match = /^\s*(\d+(?:\.\d+)?)\s*:\s*(\d+(?:\.\d+)?)\s*$/.exec(readWriteRatio);
  if (!match) return 1 / 11;
  const readPart = Number(match[1]);
  const writePart = Number(match[2]);
  const total = readPart + writePart;
  if (!Number.isFinite(total) || total <= 0) return 1 / 11;
  return writePart / total;
}

export function computeCapacityMetrics(input: CapacityInputs): ComputedCapacityMetrics {
  const dailyRequests = Math.max(0, input.dau) * Math.max(0, input.requestsPerUserPerDay);
  const avgRps = dailyRequests / 86_400;
  const peakRps = avgRps * Math.max(1, input.peakMultiplier);
  const ingressMbps = (peakRps * Math.max(0, input.avgRequestKb) * 8) / 1000;
  const egressMbps = (peakRps * Math.max(0, input.avgResponseKb) * 8) / 1000;
  const writeShare = parseWriteShare(input.readWriteRatio);
  const dailyStorageGb = (dailyRequests * writeShare * Math.max(0, input.avgRecordKb)) / (1024 * 1024);
  const totalStorageGb = dailyStorageGb * 365 * Math.max(0, input.retentionYears);
  const cacheGb = dailyStorageGb * Math.min(1, Math.max(0, input.cacheHotRatio));

  return {
    computedAvgRps: round2(avgRps),
    computedPeakRps: round2(peakRps),
    computedIngressMbps: round2(ingressMbps),
    computedEgressMbps: round2(egressMbps),
    computedDailyStorageGb: round2(dailyStorageGb),
    computedTotalStorageGb: round2(totalStorageGb),
    computedCacheGb: round2(cacheGb),
  };
}

const ZERO_LEGACY_INPUTS: CapacityInputs = {
  dau: 0,
  requestsPerUserPerDay: 0,
  readWriteRatio: "10:1",
  peakMultiplier: 1,
  avgRequestKb: 0,
  avgResponseKb: 0,
  avgRecordKb: 0,
  retentionYears: 0,
  cacheHotRatio: 0,
};

const ZERO_LEGACY_COMPUTED: ComputedCapacityMetrics = {
  computedAvgRps: 0,
  computedPeakRps: 0,
  computedIngressMbps: 0,
  computedEgressMbps: 0,
  computedDailyStorageGb: 0,
  computedTotalStorageGb: 0,
  computedCacheGb: 0,
};

/**
 * Pure deterministic calculator supporting all 5 universal workload models:
 * user_traffic, event_stream, batch_pipeline, ai_llm_inference, client_embedded.
 * Guards against 0, negative, NaN, and Infinity inputs across every formula.
 */
export function computeMultiModelCapacity(
  workloadModel: CapacityWorkloadModel,
  rawInputs: CapacityWorkloadInputs,
): MultiModelCapacityResult {
  switch (workloadModel) {
    case "user_traffic": {
      const legacyInputs: CapacityInputs = {
        dau: Math.round(num(rawInputs.dau, 0, 0)),
        requestsPerUserPerDay: num(rawInputs.requestsPerUserPerDay, 1, 0),
        readWriteRatio: typeof rawInputs.readWriteRatio === "string" && rawInputs.readWriteRatio.trim()
          ? rawInputs.readWriteRatio.trim()
          : "10:1",
        peakMultiplier: num(rawInputs.peakMultiplier, 3, 1),
        avgRequestKb: num(rawInputs.avgRequestKb, 2, 0),
        avgResponseKb: num(rawInputs.avgResponseKb, 10, 0),
        avgRecordKb: num(rawInputs.avgRecordKb, 4, 0),
        retentionYears: num(rawInputs.retentionYears, 5, 0),
        cacheHotRatio: Math.min(1, num(rawInputs.cacheHotRatio, 0.2, 0)),
      };
      const legacyComputed = computeCapacityMetrics(legacyInputs);
      return {
        workloadModel,
        inputs: { ...legacyInputs },
        computedMetrics: {
          avgRps: legacyComputed.computedAvgRps,
          peakRps: legacyComputed.computedPeakRps,
          ingressMbps: legacyComputed.computedIngressMbps,
          egressMbps: legacyComputed.computedEgressMbps,
          dailyStorageGb: legacyComputed.computedDailyStorageGb,
          totalStorageGb: legacyComputed.computedTotalStorageGb,
          cacheGb: legacyComputed.computedCacheGb,
        },
        legacyInputs,
        legacyComputed,
      };
    }

    case "event_stream": {
      const activeProducers = num(rawInputs.activeProducers, 10_000, 0);
      const eventsPerProducerPerHour = num(rawInputs.eventsPerProducerPerHour, 60, 0);
      const burstMultiplier = num(rawInputs.burstMultiplier, 3, 1);
      const avgEventKb = num(rawInputs.avgEventKb, 1, 0);
      const retentionDays = num(rawInputs.retentionDays, 30, 0);
      const replicationFactor = num(rawInputs.replicationFactor, 3, 1);

      const avgEventsPerSec = (activeProducers * eventsPerProducerPerHour) / 3600;
      const peakEventsPerSec = avgEventsPerSec * burstMultiplier;
      const ingestMbps = (peakEventsPerSec * avgEventKb * 8) / 1000;
      const dailyRawGb = (avgEventsPerSec * 86_400 * avgEventKb) / (1024 * 1024);
      const totalReplicatedGb = dailyRawGb * retentionDays * replicationFactor;

      return {
        workloadModel,
        inputs: {
          activeProducers,
          eventsPerProducerPerHour,
          burstMultiplier,
          avgEventKb,
          retentionDays,
          replicationFactor,
        },
        computedMetrics: {
          avgEventsPerSec: round2(avgEventsPerSec),
          peakEventsPerSec: round2(peakEventsPerSec),
          ingestMbps: round2(ingestMbps),
          dailyRawGb: round2(dailyRawGb),
          totalReplicatedGb: round2(totalReplicatedGb),
        },
        legacyInputs: ZERO_LEGACY_INPUTS,
        legacyComputed: {
          ...ZERO_LEGACY_COMPUTED,
          computedAvgRps: round2(avgEventsPerSec),
          computedPeakRps: round2(peakEventsPerSec),
          computedIngressMbps: round2(ingestMbps),
          computedDailyStorageGb: round2(dailyRawGb),
          computedTotalStorageGb: round2(totalReplicatedGb),
        },
      };
    }

    case "batch_pipeline": {
      const recordsPerRun = num(rawInputs.recordsPerRun, 1_000_000, 0);
      const avgRecordKb = num(rawInputs.avgRecordKb, 2, 0);
      const runsPerDay = num(rawInputs.runsPerDay, 1, 0);
      const batchWindowMinutes = num(rawInputs.batchWindowMinutes, 60, 0.1);
      const retentionDays = num(rawInputs.retentionDays, 365, 0);
      const processingAmplification = num(rawInputs.processingAmplification, 2, 1);

      const volumePerRunGb = (recordsPerRun * avgRecordKb) / (1024 * 1024);
      const windowSeconds = Math.max(1, batchWindowMinutes * 60);
      const recordsPerSecDuringWindow = recordsPerRun / windowSeconds;
      const requiredThroughputMbps = ((recordsPerRun * avgRecordKb * 8) / 1000) / windowSeconds;
      const dailyStorageGb = volumePerRunGb * runsPerDay * processingAmplification;
      const totalStorageGb = dailyStorageGb * retentionDays;

      return {
        workloadModel,
        inputs: {
          recordsPerRun,
          avgRecordKb,
          runsPerDay,
          batchWindowMinutes,
          retentionDays,
          processingAmplification,
        },
        computedMetrics: {
          volumePerRunGb: round2(volumePerRunGb),
          recordsPerSecDuringWindow: round2(recordsPerSecDuringWindow),
          requiredThroughputMbps: round2(requiredThroughputMbps),
          dailyStorageGb: round2(dailyStorageGb),
          totalStorageGb: round2(totalStorageGb),
        },
        legacyInputs: ZERO_LEGACY_INPUTS,
        legacyComputed: {
          ...ZERO_LEGACY_COMPUTED,
          computedPeakRps: round2(recordsPerSecDuringWindow),
          computedIngressMbps: round2(requiredThroughputMbps),
          computedDailyStorageGb: round2(dailyStorageGb),
          computedTotalStorageGb: round2(totalStorageGb),
        },
      };
    }

    case "ai_llm_inference": {
      const requestsPerMinute = num(rawInputs.requestsPerMinute, 120, 0);
      const avgInputTokens = num(rawInputs.avgInputTokens, 1500, 0);
      const avgOutputTokens = num(rawInputs.avgOutputTokens, 500, 0);
      const peakMultiplier = num(rawInputs.peakMultiplier, 3, 1);
      const avgLatencySeconds = num(rawInputs.avgLatencySeconds, 4, 0.05);
      const costPer1kInputUsd = num(rawInputs.costPer1kInputUsd, 0.003, 0);
      const costPer1kOutputUsd = num(rawInputs.costPer1kOutputUsd, 0.015, 0);

      const avgRps = requestsPerMinute / 60;
      const peakRps = avgRps * peakMultiplier;
      const totalTokensPerReq = avgInputTokens + avgOutputTokens;
      const avgTokensPerSec = avgRps * totalTokensPerReq;
      const peakTokensPerSec = peakRps * totalTokensPerReq;
      const peakConcurrentRequests = peakRps * avgLatencySeconds;
      const dailyRequests = requestsPerMinute * 60 * 24;
      const dailyTokensMillion = (dailyRequests * totalTokensPerReq) / 1_000_000;
      const dailyCost =
        ((dailyRequests * avgInputTokens) / 1000) * costPer1kInputUsd +
        ((dailyRequests * avgOutputTokens) / 1000) * costPer1kOutputUsd;
      const estimatedMonthlyCostUsd = dailyCost * 30;

      return {
        workloadModel,
        inputs: {
          requestsPerMinute,
          avgInputTokens,
          avgOutputTokens,
          peakMultiplier,
          avgLatencySeconds,
          costPer1kInputUsd,
          costPer1kOutputUsd,
        },
        computedMetrics: {
          avgTokensPerSec: round2(avgTokensPerSec),
          peakTokensPerSec: round2(peakTokensPerSec),
          peakConcurrentRequests: round2(peakConcurrentRequests),
          dailyTokensMillion: round2(dailyTokensMillion),
          estimatedMonthlyCostUsd: round2(estimatedMonthlyCostUsd),
        },
        legacyInputs: ZERO_LEGACY_INPUTS,
        legacyComputed: {
          ...ZERO_LEGACY_COMPUTED,
          computedAvgRps: round2(avgRps),
          computedPeakRps: round2(peakRps),
        },
      };
    }

    case "client_embedded": {
      const localStorageQuotaMb = num(rawInputs.localStorageQuotaMb, 512, 0.1);
      const ramBudgetMb = num(rawInputs.ramBudgetMb, 256, 0);
      const offlineHoursMax = num(rawInputs.offlineHoursMax, 72, 0);
      const eventsPerHourOffline = num(rawInputs.eventsPerHourOffline, 30, 0);
      const avgSyncPayloadKb = num(rawInputs.avgSyncPayloadKb, 64, 0);
      const syncIntervalMinutes = num(rawInputs.syncIntervalMinutes, 15, 0.5);

      const maxOfflineBacklogMb = (offlineHoursMax * eventsPerHourOffline * avgSyncPayloadKb) / 1024;
      const quotaUtilizationPct = localStorageQuotaMb > 0 ? (maxOfflineBacklogMb / localStorageQuotaMb) * 100 : 0;
      const syncBurstKbps = (maxOfflineBacklogMb * 1024 * 8) / 60; // Assume 60s target catch-up window
      const syncsPerDay = (24 * 60) / syncIntervalMinutes;
      const dailySyncTransferMb = (syncsPerDay * avgSyncPayloadKb) / 1024;

      return {
        workloadModel,
        inputs: {
          localStorageQuotaMb,
          ramBudgetMb,
          offlineHoursMax,
          eventsPerHourOffline,
          avgSyncPayloadKb,
          syncIntervalMinutes,
        },
        computedMetrics: {
          maxOfflineBacklogMb: round2(maxOfflineBacklogMb),
          quotaUtilizationPct: round2(quotaUtilizationPct),
          syncBurstKbps: round2(syncBurstKbps),
          dailySyncTransferMb: round2(dailySyncTransferMb),
        },
        legacyInputs: ZERO_LEGACY_INPUTS,
        legacyComputed: {
          ...ZERO_LEGACY_COMPUTED,
          computedDailyStorageGb: round2(dailySyncTransferMb / 1024),
        },
      };
    }
  }
}

@Injectable()
export class SdCapacityService {
  compute(input: CapacityInputs): ComputedCapacityMetrics {
    return computeCapacityMetrics(input);
  }

  computeForModel(workloadModel: CapacityWorkloadModel, inputs: CapacityWorkloadInputs): MultiModelCapacityResult {
    return computeMultiModelCapacity(workloadModel, inputs);
  }
}
