import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import type { ErdDiagnostic } from "@speckit-studio/client/browser";
import { AlertCircle, AlertTriangle, CheckCircle2 } from "lucide-react";
import { useState } from "react";

export interface ErdDiagnosticsPanelProps {
  diagnostics: ErdDiagnostic[];
  onJumpToTable: (tableId: string) => void;
}

export function ErdDiagnosticsPanel(props: ErdDiagnosticsPanelProps) {
  const [filter, setFilter] = useState<"all" | "error" | "warning">("all");

  const errors = props.diagnostics.filter((d) => d.severity === "error");
  const warnings = props.diagnostics.filter((d) => d.severity === "warning");
  const visible =
    filter === "all" ? props.diagnostics : props.diagnostics.filter((d) => d.severity === filter);

  return (
    <VStack gap={3} padding={4}>
      <HStack justify="between" align="center" wrap="wrap" gap={2}>
        <HStack gap={2} align="center">
          <Badge label={`${errors.length} Errors`} variant={errors.length > 0 ? "error" : "neutral"} />
          <Badge label={`${warnings.length} Warnings`} variant={warnings.length > 0 ? "warning" : "neutral"} />
        </HStack>
        <SegmentedControl
          label="Filter diagnostics"
          size="sm"
          value={filter}
          onChange={(v) => setFilter(v as "all" | "error" | "warning")}
        >
          <SegmentedControlItem value="all" label="All" />
          <SegmentedControlItem value="error" label="Errors" />
          <SegmentedControlItem value="warning" label="Warnings" />
        </SegmentedControl>
      </HStack>

      {visible.length === 0 ? (
        <Card padding={4}>
          <HStack gap={2} align="center">
            <Icon icon={CheckCircle2} size="sm" />
            <Text size="sm">No issues found in this category.</Text>
          </HStack>
        </Card>
      ) : (
        <VStack gap={2}>
          {visible.map((diag) => (
            <Card key={diag.id} padding={3}>
              <VStack gap={1.5}>
                <HStack justify="between" align="center" gap={2}>
                  <HStack gap={1.5} align="center">
                    <Icon icon={diag.severity === "error" ? AlertCircle : AlertTriangle} size="sm" />
                    <Badge
                      label={diag.severity === "error" ? "ERROR" : "WARNING"}
                      variant={diag.severity === "error" ? "error" : "warning"}
                    />
                    <Text size="xsm" weight="semibold">
                      {diag.code}
                    </Text>
                  </HStack>
                  {diag.tableId && (
                    <Button
                      label="Inspect"
                      size="sm"
                      variant="ghost"
                      onClick={() => props.onJumpToTable(diag.tableId!)}
                    />
                  )}
                </HStack>
                <Text size="xsm" color="secondary">
                  {diag.message}
                </Text>
              </VStack>
            </Card>
          ))}
        </VStack>
      )}
    </VStack>
  );
}
