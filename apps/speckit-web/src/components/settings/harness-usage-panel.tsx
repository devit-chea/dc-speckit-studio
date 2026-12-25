import { Button } from "@astryxdesign/core/Button";
import { Icon } from "@astryxdesign/core/Icon";
import { VStack } from "@astryxdesign/core/VStack";
import { Plug } from "lucide-react";
import type { AcpGatewayClient } from "../../acp/gateway-client";
import type { HarnessUsageSnapshot, SessionSummary } from "../../acp/types";
import { HarnessUsageContent } from "../agent/canvas/harness-usage-section";
import { useHarnessUsage } from "../agent/canvas/use-harness-usage";

export interface HarnessUsagePanelProps {
  isOpen: boolean;
  gateway?: AcpGatewayClient | null;
  activeSession?: SessionSummary | null;
  initialSnapshots?: HarnessUsageSnapshot[];
  onOpenConnection: () => void;
}

/** Settings pane displaying live quota windows, reset timers, and local usage across harnesses. */
export function HarnessUsagePanel({
  isOpen,
  gateway = null,
  activeSession = null,
  initialSnapshots,
  onOpenConnection,
}: HarnessUsagePanelProps) {
  const usage = useHarnessUsage({
    gateway: isOpen ? gateway : null,
    initialSnapshots,
  });

  return (
    <VStack gap={4}>
      <HarnessUsageContent
        session={activeSession}
        snapshots={usage.snapshots}
        isLoading={usage.isLoading}
        refreshingHarnessId={usage.refreshingHarnessId}
        isRefreshingAll={usage.isRefreshingAll}
        onRefresh={usage.refreshHarness}
        onRefreshAll={gateway ? usage.refreshAll : undefined}
        cardPadding={4}
        loadingVariant="skeleton"
        disconnectedAction={
          <Button
            label="Open Connection settings"
            size="sm"
            variant="secondary"
            icon={<Icon icon={Plug} size="xsm" />}
            onClick={onOpenConnection}
          />
        }
      />
    </VStack>
  );
}
