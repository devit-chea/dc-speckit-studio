import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack } from "@astryxdesign/core/HStack";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Selector } from "@astryxdesign/core/Selector";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Token } from "@astryxdesign/core/Token";
import { VStack } from "@astryxdesign/core/VStack";
import type {
  AdrRecord,
  SdDiagnostic,
  SdDiagnosticsSummary,
  SystemDesignMutationOp,
  WaivedSdDiagnostic,
} from "@speckit-studio/client/browser";
import { useState } from "react";

export interface SdDiagnosticsPanelProps {
  diagnostics: readonly SdDiagnostic[];
  waivedDiagnostics?: readonly WaivedSdDiagnostic[];
  adrs?: readonly AdrRecord[];
  summary: SdDiagnosticsSummary;
  isReadonly?: boolean;
  onJumpToElement: (elementId: string) => void;
  onApplyOperations?: (
    ops: SystemDesignMutationOp[],
    opts?: { label?: string; confirmDestructive?: boolean },
  ) => Promise<unknown>;
}

export function SdDiagnosticsPanel({
  diagnostics,
  waivedDiagnostics = [],
  adrs = [],
  summary,
  isReadonly = false,
  onJumpToElement,
  onApplyOperations,
}: SdDiagnosticsPanelProps) {
  const [tab, setTab] = useState<"active" | "waived">("active");
  const [waivingId, setWaivingId] = useState<string | null>(null);
  const [rationale, setRationale] = useState("");
  const [adrNumber, setAdrNumber] = useState<string>("");

  const handleConfirmWaive = async (d: SdDiagnostic) => {
    if (!onApplyOperations || !rationale.trim()) return;
    await onApplyOperations(
      [
        {
          op: "upsert_diagnostic_waiver",
          code: d.code,
          entityType: d.entityType,
          entityKeyOrId: d.entityId,
          rationale: rationale.trim(),
          adrIdOrNumber: adrNumber ? Number(adrNumber) : null,
        },
      ],
      { label: `Waive ${d.code}` },
    );
    setWaivingId(null);
    setRationale("");
    setAdrNumber("");
  };

  const handleRemoveWaiver = async (w: WaivedSdDiagnostic) => {
    if (!onApplyOperations) return;
    await onApplyOperations(
      [
        {
          op: "delete_diagnostic_waiver",
          code: w.waiver.code,
          entityType: w.waiver.entityType,
          entityKeyOrId: w.waiver.entityId,
        },
      ],
      { label: `Restore ${w.waiver.code}` },
    );
  };

  return (
    <VStack gap={3} padding={4} width="100%" aria-label="Architecture diagnostics panel">
      <HStack justify="between" align="center" width="100%" wrap="wrap" gap={2}>
        <Heading level={4}>Architecture Diagnostics</Heading>
        <HStack gap={1}>
          <Token label={`${summary.errors} errors`} size="sm" color={summary.errors > 0 ? "red" : "default"} />
          <Token label={`${summary.warnings} warnings`} size="sm" color="default" />
          {(summary.waived ?? waivedDiagnostics.length) > 0 && (
            <Token label={`${summary.waived ?? waivedDiagnostics.length} waived`} size="sm" color="blue" />
          )}
        </HStack>
      </HStack>

      {waivedDiagnostics.length > 0 && (
        <SegmentedControl
          label="Diagnostics view"
          size="sm"
          value={tab}
          onChange={(v) => setTab(v as "active" | "waived")}
        >
          <SegmentedControlItem value="active" label={`Active (${diagnostics.length})`} />
          <SegmentedControlItem value="waived" label={`Waived (${waivedDiagnostics.length})`} />
        </SegmentedControl>
      )}

      {tab === "active" && diagnostics.length === 0 && (
        <Banner
          status="success"
          title="Zero active architecture issues"
          description="All context-aware structural, security, and reliability checks passed."
        />
      )}

      {tab === "active" &&
        diagnostics.map((d) => (
          <Card key={d.id} padding={3}>
            <VStack gap={1.5} width="100%">
              <HStack justify="between" align="center" width="100%" wrap="wrap" gap={1}>
                <HStack gap={1}>
                  <Token label={d.severity.toUpperCase()} size="sm" color={d.severity === "error" ? "red" : "default"} />
                  <Token label={d.code} size="sm" color="default" />
                </HStack>
                <HStack gap={1}>
                  {d.entityType === "element" && (
                    <Button label="Inspect" size="sm" variant="ghost" onClick={() => onJumpToElement(d.entityId)} />
                  )}
                  {!isReadonly && onApplyOperations && (
                    <Button
                      label={waivingId === d.id ? "Cancel" : "Waive"}
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setWaivingId(waivingId === d.id ? null : d.id);
                        setRationale("");
                        setAdrNumber("");
                      }}
                    />
                  )}
                </HStack>
              </HStack>
              <Text type="supporting">{d.message}</Text>
              <Text type="supporting" color="secondary">
                {d.suggestion}
              </Text>
              {waivingId === d.id && (
                <VStack gap={1.5} width="100%">
                  <TextInput
                    label="Waiver Rationale (required)"
                    size="sm"
                    width="100%"
                    value={rationale}
                    onChange={setRationale}
                    placeholder="Document why this architectural exception is intentional"
                  />
                  {adrs.length > 0 && (
                    <Selector
                      label="Linked ADR (optional)"
                      size="sm"
                      options={[
                        { value: "", label: "No linked ADR" },
                        ...adrs.map((a) => ({
                          value: String(a.adrNumber),
                          label: `ADR-${String(a.adrNumber).padStart(3, "0")}: ${a.title}`,
                        })),
                      ]}
                      value={adrNumber}
                      onChange={(v) => typeof v === "string" && setAdrNumber(v)}
                    />
                  )}
                  <HStack justify="end" width="100%">
                    <Button
                      label="Confirm Waiver"
                      size="sm"
                      variant="primary"
                      isDisabled={!rationale.trim()}
                      onClick={() => void handleConfirmWaive(d)}
                    />
                  </HStack>
                </VStack>
              )}
            </VStack>
          </Card>
        ))}

      {tab === "waived" &&
        waivedDiagnostics.map((item) => {
          const linkedAdr = item.waiver.adrId ? adrs.find((a) => a.id === item.waiver.adrId) : null;
          return (
            <Card key={item.waiver.id} padding={3}>
              <VStack gap={1.5} width="100%">
                <HStack justify="between" align="center" width="100%" wrap="wrap" gap={1}>
                  <HStack gap={1}>
                    <Token label="WAIVED" size="sm" color="blue" />
                    <Token label={item.waiver.code} size="sm" color="default" />
                    {linkedAdr && (
                      <Token label={`ADR-${String(linkedAdr.adrNumber).padStart(3, "0")}`} size="sm" color="default" />
                    )}
                  </HStack>
                  {!isReadonly && onApplyOperations && (
                    <Button
                      label="Restore Check"
                      size="sm"
                      variant="ghost"
                      onClick={() => void handleRemoveWaiver(item)}
                    />
                  )}
                </HStack>
                <Text type="supporting">{item.diagnostic.message}</Text>
                <Text type="supporting" color="secondary">
                  Rationale: {item.waiver.rationale}
                </Text>
              </VStack>
            </Card>
          );
        })}
    </VStack>
  );
}
