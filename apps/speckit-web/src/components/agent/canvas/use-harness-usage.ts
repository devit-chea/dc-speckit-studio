import { useCallback, useEffect, useState } from "react";
import type { AcpGatewayClient } from "../../../acp/gateway-client";
import type { HarnessUsageSnapshot } from "../../../acp/types";
import { onHarnessUsageAnnounced } from "../active-session-pointer";

export interface UseHarnessUsageOptions {
  gateway?: AcpGatewayClient | null;
  initialSnapshots?: HarnessUsageSnapshot[];
}

export interface UseHarnessUsageResult {
  snapshots: HarnessUsageSnapshot[];
  isLoading: boolean;
  refreshingHarnessId: string | null;
  isRefreshingAll: boolean;
  refreshHarness: (harnessId: string) => void;
  refreshAll: () => void;
}

function upsertSnapshot(
  current: HarnessUsageSnapshot[],
  next: HarnessUsageSnapshot,
): HarnessUsageSnapshot[] {
  const index = current.findIndex((item) => item.harnessId === next.harnessId);
  if (index === -1) return [...current, next];
  const updated = [...current];
  updated[index] = next;
  return updated;
}

/**
 * Loads non-consumptive harness usage snapshots from the ACP gateway on mount,
 * supports single-harness on-demand refresh, and subscribes to live passive
 * `harness_usage` events broadcast from active turns.
 */
export function useHarnessUsage({
  gateway,
  initialSnapshots = [],
}: UseHarnessUsageOptions): UseHarnessUsageResult {
  const [snapshots, setSnapshots] = useState<HarnessUsageSnapshot[]>(initialSnapshots);
  const [isLoading, setIsLoading] = useState<boolean>(() => Boolean(gateway) && initialSnapshots.length === 0);
  const [refreshingHarnessId, setRefreshingHarnessId] = useState<string | null>(null);
  const [isRefreshingAll, setIsRefreshingAll] = useState<boolean>(false);

  useEffect(() => {
    if (!gateway) {
      setIsLoading(false);
      return;
    }
    let cancelled = false;
    setIsLoading((prev) => prev || snapshots.length === 0);
    gateway
      .getHarnessUsage()
      .then((res) => {
        if (!cancelled) setSnapshots(res.harnesses);
      })
      .catch(() => {
        // Preserve any initial or cached snapshots if gateway is momentarily unreachable.
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [gateway]);

  useEffect(() => {
    return onHarnessUsageAnnounced((usage) => {
      setSnapshots((current) => upsertSnapshot(current, usage));
    });
  }, []);

  const refreshHarness = useCallback(
    (harnessId: string) => {
      if (!gateway || refreshingHarnessId || isRefreshingAll) return;
      setRefreshingHarnessId(harnessId);
      gateway
        .getAgentUsage(harnessId, { refresh: true })
        .then((res) => {
          setSnapshots((current) => upsertSnapshot(current, res.usage));
        })
        .catch(() => {
          // Non-blocking: preserve last-known snapshot when refresh request fails.
        })
        .finally(() => {
          setRefreshingHarnessId((current) => (current === harnessId ? null : current));
        });
    },
    [gateway, refreshingHarnessId, isRefreshingAll],
  );

  const refreshAll = useCallback(() => {
    if (!gateway || isRefreshingAll || refreshingHarnessId) return;
    setIsRefreshingAll(true);
    gateway
      .getHarnessUsage({ refresh: true })
      .then((res) => {
        setSnapshots(res.harnesses);
      })
      .catch(() => {
        // Non-blocking: preserve last-known snapshots when refresh fails.
      })
      .finally(() => {
        setIsRefreshingAll(false);
      });
  }, [gateway, isRefreshingAll, refreshingHarnessId]);

  return {
    snapshots,
    isLoading,
    refreshingHarnessId,
    isRefreshingAll,
    refreshHarness,
    refreshAll,
  };
}
