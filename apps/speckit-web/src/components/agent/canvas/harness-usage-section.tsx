import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Code } from "@astryxdesign/core/Code";
import { Collapsible } from "@astryxdesign/core/Collapsible";
import { Divider } from "@astryxdesign/core/Divider";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { StackItem } from "@astryxdesign/core/Layout";
import { MetadataList, MetadataListItem } from "@astryxdesign/core/MetadataList";
import { ProgressBar } from "@astryxdesign/core/ProgressBar";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Selector } from "@astryxdesign/core/Selector";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { Spinner } from "@astryxdesign/core/Spinner";
import { Text } from "@astryxdesign/core/Text";
import { Tooltip } from "@astryxdesign/core/Tooltip";
import { VStack } from "@astryxdesign/core/VStack";
import { AlertTriangle, Clock, Gauge, RefreshCw } from "lucide-react";
import { Fragment, type ReactNode, useEffect, useMemo, useState } from "react";
import type {
  ExtraAllowance,
  HarnessUsageSnapshot,
  LocalUsageSummary,
  SessionSummary,
  UsagePool,
  UsageWindow,
} from "../../../acp/types";
import { HarnessLogo } from "../harness-logo";
import {
  formatHarnessShortLabel,
  formatRelativeUpdated,
  formatResetClock,
  formatResetCountdown,
  formatTokenCount,
  formatUsageWindowValue,
  formatUsd,
  getUsageBarMetrics,
  getUsageStatusMeta,
  hasWeeklyCapReached,
  orderUsageSnapshots,
  resolveDefaultHarnessId,
} from "./harness-usage-format";

export interface HarnessUsageContentProps {
  session: SessionSummary | null;
  snapshots: HarnessUsageSnapshot[];
  isLoading?: boolean;
  refreshingHarnessId?: string | null;
  isRefreshingAll?: boolean;
  initialHarness?: string;
  onRefresh: (harnessId: string) => void;
  onRefreshAll?: () => void;
  cardPadding?: 3 | 4;
  loadingVariant?: "spinner" | "skeleton";
  disconnectedAction?: ReactNode;
}

interface HarnessUsageSectionProps {
  session: SessionSummary | null;
  snapshots: HarnessUsageSnapshot[];
  isLoading?: boolean;
  refreshingHarnessId?: string | null;
  initialHarness?: string;
  onRefresh: (harnessId: string) => void;
}

function UsageWindowRow({ window }: { window: UsageWindow }) {
  const metrics = getUsageBarMetrics(window);
  const valueLabel = formatUsageWindowValue(window);
  const countdown = formatResetCountdown(window.resetsAt);
  const resetClock = formatResetClock(window.resetsAt);

  return (
    <VStack gap={1}>
      <ProgressBar
        label={window.label}
        value={metrics.value}
        max={100}
        variant={metrics.variant}
        hasValueLabel
        formatValueLabel={() => valueLabel}
      />
      {(countdown || resetClock) && (
        <HStack justify="between" align="center" gap={2}>
          <HStack gap={1} align="center">
            <Icon icon={Clock} size="xsm" color="tertiary" />
            <Text type="supporting" color="secondary" hasTabularNumbers>
              {countdown ? `Resets ${countdown}` : "Reset"}
            </Text>
          </HStack>
          {resetClock && (
            <Text type="supporting" color="secondary" hasTabularNumbers>
              {resetClock}
            </Text>
          )}
        </HStack>
      )}
    </VStack>
  );
}

function UsagePoolBlock({ pool }: { pool: UsagePool }) {
  return (
    <VStack gap={3}>
      {pool.label && (
        <HStack justify="between" align="center" gap={2}>
          <StackItem size="static">
            <Text type="label" color="primary" textWrap="nowrap">
              {pool.label}
            </Text>
          </StackItem>
          {pool.subtitle && (
            <StackItem size="fill">
              <Text type="supporting" color="secondary" maxLines={1} justify="end">
                {pool.subtitle}
              </Text>
            </StackItem>
          )}
        </HStack>
      )}
      {pool.windows.map((window) => (
        <UsageWindowRow key={window.id} window={window} />
      ))}
    </VStack>
  );
}

function ExtraAllowanceBlock({ extra }: { extra: ExtraAllowance }) {
  const tone = extra.tone ?? "neutral";

  return (
    <>
      <Divider />
      <VStack gap={1}>
        <HStack justify="between" align="center" gap={2}>
          <HStack gap={1.5} align="center">
            {tone !== "neutral" && (
              <Icon icon={AlertTriangle} size="xsm" color={tone === "error" ? "error" : "warning"} />
            )}
            <Text type="label" color="secondary" maxLines={1}>
              {extra.label}
            </Text>
          </HStack>
          {tone === "neutral" ? (
            <Text type="supporting" color="primary" hasTabularNumbers>
              {extra.value}
            </Text>
          ) : (
            <Badge label={extra.value} variant={tone === "error" ? "error" : "warning"} />
          )}
        </HStack>
        <Text type="supporting" color="secondary">
          {extra.detail}
        </Text>
      </VStack>
    </>
  );
}

function LocalUsageBlock({ localStats }: { localStats: LocalUsageSummary }) {
  const topModels = localStats.topModels
    .slice(0, 3)
    .map((m) => (m.tokens !== undefined ? `${m.model} (${formatTokenCount(m.tokens)})` : m.model))
    .join(", ");

  return (
    <>
      <Divider />
      <VStack gap={2}>
        <Text type="label" color="secondary">
          {localStats.periodLabel}
        </Text>
        <MetadataList>
          {localStats.sessions !== undefined && (
            <MetadataListItem label="Sessions">{String(localStats.sessions)}</MetadataListItem>
          )}
          {localStats.totalTokens !== undefined && (
            <MetadataListItem label="Tokens">{formatTokenCount(localStats.totalTokens)}</MetadataListItem>
          )}
          {localStats.estimatedCostUsd !== undefined && (
            <MetadataListItem label="Estimated spend">{formatUsd(localStats.estimatedCostUsd)}</MetadataListItem>
          )}
          {topModels && <MetadataListItem label="Top models">{topModels}</MetadataListItem>}
        </MetadataList>
      </VStack>
    </>
  );
}

function StatusNoticeBlock({
  snapshot,
  isRefreshing,
  onRetry,
}: {
  snapshot: HarnessUsageSnapshot;
  isRefreshing: boolean;
  onRetry: () => void;
}) {
  const statusMeta = getUsageStatusMeta(snapshot.status);
  if (!statusMeta) return null;

  const guidanceMentionsRetry = Boolean(snapshot.guidance && /retry/i.test(snapshot.guidance));
  const descriptionParts = [
    snapshot.statusMessage,
    snapshot.retryAfterSeconds && !guidanceMentionsRetry
      ? `Retry available in ${snapshot.retryAfterSeconds}s.`
      : null,
    snapshot.guidance,
  ].filter((part): part is string => Boolean(part));

  return (
    <Banner
      status={statusMeta.bannerStatus}
      title={statusMeta.label}
      description={descriptionParts.join(" ") || undefined}
      collapsible={false}
      endContent={
        snapshot.status === "error" || snapshot.status === "partial" ? (
          <Button
            label="Retry"
            size="sm"
            variant="secondary"
            isDisabled={isRefreshing}
            onClick={onRetry}
          />
        ) : undefined
      }
    />
  );
}

function HarnessUsageSkeleton({ cardPadding }: { cardPadding: 3 | 4 }) {
  return (
    <VStack gap={3} aria-busy="true" aria-label="Loading harness usage">
      <HStack gap={1.5} width="100%">
        <Skeleton width="33%" height={32} radius={2} index={0} />
        <Skeleton width="33%" height={32} radius={2} index={1} />
        <Skeleton width="33%" height={32} radius={2} index={2} />
      </HStack>
      <Card variant="muted" padding={cardPadding}>
        <VStack gap={4}>
          <HStack justify="between" align="center" gap={2}>
            <VStack gap={1.5}>
              <Skeleton width={160} height={18} radius={2} index={0} />
              <Skeleton width={96} height={14} radius={2} index={1} />
            </VStack>
            <Skeleton width={84} height={26} radius={2} index={1} />
          </HStack>
          <Divider variant="subtle" />
          <VStack gap={3}>
            <HStack justify="between" align="center" gap={2}>
              <Skeleton width={120} height={16} radius={2} index={2} />
              <Skeleton width={180} height={14} radius={2} index={2} />
            </HStack>
            <VStack gap={1.5}>
              <HStack justify="between" align="center">
                <Skeleton width={170} height={14} radius={2} index={3} />
                <Skeleton width={56} height={14} radius={2} index={3} />
              </HStack>
              <Skeleton width="100%" height={8} radius="rounded" index={3} />
            </VStack>
            <VStack gap={1.5}>
              <HStack justify="between" align="center">
                <Skeleton width={150} height={14} radius={2} index={4} />
                <Skeleton width={56} height={14} radius={2} index={4} />
              </HStack>
              <Skeleton width="100%" height={8} radius="rounded" index={4} />
            </VStack>
          </VStack>
        </VStack>
      </Card>
    </VStack>
  );
}

/**
 * Core harness usage switcher + quota/stats card shared by the SpecCanvas sidebar
 * and the Settings dialog Harness usage panel.
 */
export function HarnessUsageContent({
  session,
  snapshots: rawSnapshots,
  isLoading = false,
  refreshingHarnessId = null,
  isRefreshingAll = false,
  initialHarness,
  onRefresh,
  onRefreshAll,
  cardPadding = 3,
  loadingVariant = "spinner",
  disconnectedAction,
}: HarnessUsageContentProps) {
  const snapshots = useMemo(() => orderUsageSnapshots(rawSnapshots), [rawSnapshots]);
  const activeSessionHarness = session?.agentId?.toLowerCase();
  const [selectedHarness, setSelectedHarness] = useState<string>(
    () => initialHarness ?? resolveDefaultHarnessId(session, snapshots),
  );
  const [isUserPinned, setIsUserPinned] = useState<boolean>(Boolean(initialHarness));

  useEffect(() => {
    if (initialHarness || isUserPinned) return;
    if (snapshots.length === 0) return;
    setSelectedHarness(resolveDefaultHarnessId(session, snapshots));
  }, [activeSessionHarness, initialHarness, isUserPinned, session, snapshots]);

  const snapshot =
    snapshots.find((item) => item.harnessId === selectedHarness) ??
    snapshots.find((item) => item.harnessId === resolveDefaultHarnessId(session, snapshots)) ??
    snapshots[0] ??
    null;

  const handleSelectHarness = (nextId: string) => {
    setSelectedHarness(nextId);
    setIsUserPinned(nextId.toLowerCase() !== activeSessionHarness);
  };

  const isSessionHarness = Boolean(snapshot && activeSessionHarness === snapshot.harnessId.toLowerCase());
  const isWeeklyCapped = snapshot ? hasWeeklyCapReached(snapshot) : false;
  const isRefreshing = Boolean(isRefreshingAll || (snapshot && refreshingHarnessId === snapshot.harnessId));
  const isUnfetched = Boolean(
    snapshot &&
      snapshot.fetchedAt === null &&
      snapshot.status === "partial" &&
      snapshot.pools.length === 0 &&
      !snapshot.extra &&
      !snapshot.localStats &&
      !snapshot.statusMessage,
  );
  const statusMeta = snapshot && !isUnfetched ? getUsageStatusMeta(snapshot.status) : null;
  const relativeUpdated = snapshot ? formatRelativeUpdated(snapshot.fetchedAt) : "";

  const providerSwitcher =
    snapshots.length > 0 && snapshots.length <= 3 && snapshot ? (
      <SegmentedControl
        label="Harness usage provider"
        size="sm"
        layout="fill"
        value={snapshot.harnessId}
        onChange={(value) => handleSelectHarness(value)}
      >
        {snapshots.map((item) => (
          <SegmentedControlItem
            key={item.harnessId}
            value={item.harnessId}
            label={formatHarnessShortLabel(item)}
            icon={<HarnessLogo harness={item.harnessId} size="xsm" />}
          />
        ))}
      </SegmentedControl>
    ) : snapshots.length > 3 && snapshot ? (
      <VStack gap={0} width="100%">
        <Selector
          label="Harness usage provider"
          isLabelHidden
          size="sm"
          hasSearch={snapshots.length > 6}
          searchPlaceholder="Filter harnesses…"
          startIcon={<HarnessLogo harness={snapshot.harnessId} size="xsm" />}
          renderOption={(option) => {
            const isOptionActive = activeSessionHarness === option.value.toLowerCase();
            return (
              <HStack gap={2} align="center" justify="between">
                <HStack gap={2} align="center">
                  <HarnessLogo harness={option.value} size="sm" />
                  <Text maxLines={1}>{option.label ?? option.value}</Text>
                </HStack>
                {isOptionActive && <Badge label="Active" variant="info" />}
              </HStack>
            );
          }}
          options={snapshots.map((item) => ({
            value: item.harnessId,
            label: item.label,
            description: item.planLabel ?? item.statusMessage ?? undefined,
          }))}
          value={snapshot.harnessId}
          onChange={(value) => value && handleSelectHarness(value)}
        />
      </VStack>
    ) : null;

  return (
    <VStack gap={3}>
      {providerSwitcher &&
        (onRefreshAll && snapshots.length > 1 ? (
          <HStack gap={2} align="center" wrap="wrap">
            <StackItem size="fill">{providerSwitcher}</StackItem>
            <StackItem size="static">
              <Button
                label={isRefreshingAll ? "Refreshing…" : "Refresh all"}
                size="sm"
                variant="secondary"
                isDisabled={isRefreshingAll || Boolean(refreshingHarnessId)}
                icon={
                  isRefreshingAll ? (
                    <Spinner size="sm" aria-label="Refreshing all harnesses" />
                  ) : (
                    <Icon icon={RefreshCw} size="xsm" />
                  )
                }
                onClick={onRefreshAll}
              />
            </StackItem>
          </HStack>
        ) : (
          providerSwitcher
        ))}

      {isLoading &&
        !snapshot &&
        (loadingVariant === "skeleton" ? (
          <HarnessUsageSkeleton cardPadding={cardPadding} />
        ) : (
          <Card variant="muted" padding={cardPadding}>
            <HStack gap={2} align="center">
              <Spinner size="sm" aria-label="Loading harness usage" />
              <Text type="supporting" color="secondary">
                Checking harness usage…
              </Text>
            </HStack>
          </Card>
        ))}

      {!isLoading && !snapshot && (
        <Card variant="muted" padding={cardPadding}>
          <VStack gap={3} align="start">
            <Text type="supporting" color="secondary">
              Connect the agent gateway to inspect live harness quotas and local usage.
            </Text>
            {disconnectedAction}
          </VStack>
        </Card>
      )}

      {snapshot && (
        <Card variant="muted" padding={cardPadding}>
          <VStack gap={3}>
            <HStack justify="between" align="start" gap={2}>
              <StackItem size="fill">
                <VStack gap={0.5}>
                  <HStack gap={1.5} align="center" wrap="wrap">
                    <HarnessLogo harness={snapshot.harnessId} size="sm" />
                    <Text type="label" maxLines={1}>
                      {snapshot.label}
                    </Text>
                    {isSessionHarness && <Badge label="Active" variant="info" />}
                    {snapshot.isStale && <Badge label="Stale" variant="warning" />}
                    {statusMeta && !snapshot.pools.length && (
                      <Badge label={statusMeta.label} variant={statusMeta.badgeVariant} />
                    )}
                  </HStack>
                  {(snapshot.planLabel || snapshot.sourceLabel) && (
                    <Text type="supporting" color="secondary">
                      {snapshot.planLabel}
                      {snapshot.planLabel && snapshot.sourceLabel ? " · " : null}
                      {snapshot.sourceLabel && (
                        <Code size="inherit" color="inherit">
                          {snapshot.sourceLabel}
                        </Code>
                      )}
                    </Text>
                  )}
                </VStack>
              </StackItem>

              {!isUnfetched && (
                <StackItem size="static">
                  <HStack gap={1} align="center">
                    {snapshot.fetchedAt ? (
                      <Tooltip content={`Fetched ${new Date(snapshot.fetchedAt).toLocaleString()}`}>
                        <Text type="supporting" color="secondary" textWrap="nowrap" hasTabularNumbers>
                          {relativeUpdated}
                        </Text>
                      </Tooltip>
                    ) : (
                      <Text type="supporting" color="secondary" textWrap="nowrap">
                        {relativeUpdated}
                      </Text>
                    )}
                    <IconButton
                      label={`Refresh ${snapshot.label} usage`}
                      tooltip="Refresh harness usage"
                      size="sm"
                      variant="ghost"
                      isDisabled={isRefreshing}
                      icon={
                        isRefreshing ? (
                          <Spinner size="sm" aria-label={`Refreshing ${snapshot.label}`} />
                        ) : (
                          <Icon icon={RefreshCw} size="xsm" />
                        )
                      }
                      onClick={() => onRefresh(snapshot.harnessId)}
                    />
                  </HStack>
                </StackItem>
              )}
            </HStack>

            {isUnfetched ? (
              <>
                <Divider />
                <VStack gap={3} align="center" paddingBlock={4}>
                  <Text type="supporting" color="secondary" justify="center">
                    No cached usage yet.
                  </Text>
                  <Button
                    label={isRefreshing ? "Refreshing…" : "Refresh usage"}
                    size="sm"
                    variant="secondary"
                    isDisabled={isRefreshing}
                    icon={
                      isRefreshing ? (
                        <Spinner size="sm" aria-label={`Refreshing ${snapshot.label}`} />
                      ) : (
                        <Icon icon={RefreshCw} size="xsm" />
                      )
                    }
                    onClick={() => onRefresh(snapshot.harnessId)}
                  />
                </VStack>
              </>
            ) : (
              <StatusNoticeBlock
                snapshot={snapshot}
                isRefreshing={isRefreshing}
                onRetry={() => onRefresh(snapshot.harnessId)}
              />
            )}

            {isWeeklyCapped && (
              <HStack gap={1.5} align="center">
                <Icon icon={AlertTriangle} size="xsm" color="warning" />
                <Text type="supporting" color="secondary">
                  Weekly cap reached — 5-hour refreshes pause until weekly reset.
                </Text>
              </HStack>
            )}

            {snapshot.pools.length > 0 && (
              <>
                <Divider />
                <VStack gap={3}>
                  {snapshot.pools.map((pool, index) => (
                    <Fragment key={pool.id}>
                      {index > 0 && <Divider />}
                      <UsagePoolBlock pool={pool} />
                    </Fragment>
                  ))}
                </VStack>
              </>
            )}

            {snapshot.extra && <ExtraAllowanceBlock extra={snapshot.extra} />}
            {snapshot.localStats && <LocalUsageBlock localStats={snapshot.localStats} />}
          </VStack>
        </Card>
      )}
    </VStack>
  );
}

/**
 * Displays non-consumptive quota windows, overflow credits, local usage stats,
 * and degraded/auth notices across all Studio-supported harnesses inside a collapsible sidebar section.
 */
export function HarnessUsageSection(props: HarnessUsageSectionProps) {
  return (
    <Collapsible
      defaultIsOpen
      trigger={
        <HStack gap={1.5} align="center">
          <Icon icon={Gauge} size="xsm" color="secondary" />
          <Text type="label" color="secondary">
            Harness usage
          </Text>
        </HStack>
      }
    >
      <VStack paddingBlockStart={3}>
        <HarnessUsageContent {...props} />
      </VStack>
    </Collapsible>
  );
}
