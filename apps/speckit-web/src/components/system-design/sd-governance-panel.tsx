import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack } from "@astryxdesign/core/HStack";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Selector } from "@astryxdesign/core/Selector";
import { Text } from "@astryxdesign/core/Text";
import { TextArea } from "@astryxdesign/core/TextArea";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Token } from "@astryxdesign/core/Token";
import { VStack } from "@astryxdesign/core/VStack";
import {
  CAPACITY_WORKLOAD_MODELS,
  NFR_CATEGORY_CATALOG,
  type AdrStatus,
  type CanonicalSystemDesignDocument,
  type CapacityWorkloadInputs,
  type CapacityWorkloadModel,
  type NfrCategory,
  type NfrPriority,
  type SystemDesignMutationOp,
} from "@speckit-studio/client/browser";
import { useState } from "react";

export interface SdGovernancePanelProps {
  model: CanonicalSystemDesignDocument;
  isReadonly: boolean;
  onApplyOperations: (ops: SystemDesignMutationOp[], opts?: { label?: string; confirmDestructive?: boolean }) => Promise<unknown>;
  onSelectElement: (id: string) => void;
}

const DEFAULT_MODEL_FIELDS: Record<CapacityWorkloadModel, Record<string, string>> = {
  user_traffic: { dau: "1000000", requestsPerUserPerDay: "10", peakMultiplier: "3", readWriteRatio: "10:1" },
  event_stream: { activeProducers: "50000", eventsPerProducerPerHour: "60", burstMultiplier: "3", avgEventKb: "1", retentionDays: "30", replicationFactor: "3" },
  batch_pipeline: { recordsPerRun: "5000000", avgRecordKb: "2", runsPerDay: "1", batchWindowMinutes: "60", retentionDays: "365", processingAmplification: "2" },
  ai_llm_inference: { requestsPerMinute: "120", avgInputTokens: "1500", avgOutputTokens: "500", peakMultiplier: "3", avgLatencySeconds: "4", costPer1kInputUsd: "0.003", costPer1kOutputUsd: "0.015" },
  client_embedded: { localStorageQuotaMb: "512", ramBudgetMb: "256", offlineHoursMax: "72", eventsPerHourOffline: "30", avgSyncPayloadKb: "64", syncIntervalMinutes: "15" },
};

const FIELD_LABELS: Record<string, string> = {
  dau: "DAU",
  requestsPerUserPerDay: "Req/User/Day",
  peakMultiplier: "Peak Factor",
  readWriteRatio: "Read:Write",
  activeProducers: "Active Devices/Producers",
  eventsPerProducerPerHour: "Events/Producer/Hr",
  burstMultiplier: "Burst Factor",
  avgEventKb: "Avg Event (KB)",
  retentionDays: "Retention (Days)",
  replicationFactor: "Replication",
  recordsPerRun: "Records/Run",
  avgRecordKb: "Avg Record (KB)",
  runsPerDay: "Runs/Day",
  batchWindowMinutes: "Window (Min)",
  processingAmplification: "Amplification",
  requestsPerMinute: "Requests/Min",
  avgInputTokens: "Avg Input Tokens",
  avgOutputTokens: "Avg Output Tokens",
  avgLatencySeconds: "Avg Latency (s)",
  costPer1kInputUsd: "$/1K Input",
  costPer1kOutputUsd: "$/1K Output",
  localStorageQuotaMb: "Local Quota (MB)",
  ramBudgetMb: "RAM Budget (MB)",
  offlineHoursMax: "Max Offline (Hr)",
  eventsPerHourOffline: "Offline Events/Hr",
  avgSyncPayloadKb: "Sync Payload (KB)",
  syncIntervalMinutes: "Sync Interval (Min)",
};

export function SdGovernancePanel({ model, isReadonly, onApplyOperations, onSelectElement }: SdGovernancePanelProps) {
  const [tab, setTab] = useState<"nfrs" | "capacity" | "adrs">("nfrs");

  // NFR form
  const [nfrTitle, setNfrTitle] = useState("");
  const [nfrCategory, setNfrCategory] = useState<NfrCategory>("latency");
  const [nfrTarget, setNfrTarget] = useState("");
  const [nfrPriority, setNfrPriority] = useState<NfrPriority>("must");

  // Multi-model Capacity form
  const [capName, setCapName] = useState("");
  const [capModel, setCapModel] = useState<CapacityWorkloadModel>("user_traffic");
  const [capFields, setCapFields] = useState<Record<string, string>>(DEFAULT_MODEL_FIELDS.user_traffic);

  // ADR form
  const [adrTitle, setAdrTitle] = useState("");
  const [adrStatus, setAdrStatus] = useState<AdrStatus>("proposed");
  const [adrContext, setAdrContext] = useState("");
  const [adrDecision, setAdrDecision] = useState("");
  const [adrConsequences, setAdrConsequences] = useState("");

  const elById = new Map(model.elements.map((e) => [e.id, e]));

  const handleModelChange = (nextModel: CapacityWorkloadModel) => {
    setCapModel(nextModel);
    setCapFields({ ...DEFAULT_MODEL_FIELDS[nextModel] });
  };

  const handleAddNfr = async () => {
    if (!nfrTitle.trim() || !nfrTarget.trim() || isReadonly) return;
    const key = `nfr_${Date.now().toString(36)}`;
    await onApplyOperations(
      [{ op: "create_nfr", key, category: nfrCategory, title: nfrTitle.trim(), targetMetric: nfrTarget.trim(), priority: nfrPriority }],
      { label: `Add NFR ${nfrTitle.trim()}` },
    );
    setNfrTitle("");
    setNfrTarget("");
  };

  const handleAddCapacity = async () => {
    if (!capName.trim() || isReadonly) return;
    const key = `cap_${Date.now().toString(36)}`;
    const parsedInputs: CapacityWorkloadInputs = {};
    for (const [k, raw] of Object.entries(capFields)) {
      if (k === "readWriteRatio") {
        parsedInputs[k] = raw.trim() || "10:1";
      } else {
        const n = Number(raw);
        parsedInputs[k] = Number.isFinite(n) ? Math.max(0, n) : 0;
      }
    }
    await onApplyOperations(
      [
        {
          op: "upsert_capacity_estimate",
          key,
          name: capName.trim(),
          workloadModel: capModel,
          inputs: parsedInputs,
          ...(capModel === "user_traffic"
            ? {
                dau: Number(parsedInputs.dau ?? 0),
                requestsPerUserPerDay: Number(parsedInputs.requestsPerUserPerDay ?? 1),
                peakMultiplier: Math.max(1, Number(parsedInputs.peakMultiplier ?? 3)),
                readWriteRatio: String(parsedInputs.readWriteRatio ?? "10:1"),
              }
            : {}),
        },
      ],
      { label: `Add capacity estimate ${capName.trim()}` },
    );
    setCapName("");
  };

  const handleAddAdr = async () => {
    if (!adrTitle.trim() || isReadonly) return;
    await onApplyOperations(
      [
        {
          op: "create_adr",
          title: adrTitle.trim(),
          status: adrStatus,
          context: adrContext.trim(),
          decision: adrDecision.trim(),
          consequences: adrConsequences.trim(),
        },
      ],
      { label: `Create ADR ${adrTitle.trim()}` },
    );
    setAdrTitle("");
    setAdrContext("");
    setAdrDecision("");
    setAdrConsequences("");
  };

  return (
    <VStack gap={4} padding={4} width="100%" aria-label="Architecture governance workspace">
      <HStack justify="between" align="center" width="100%" wrap="wrap">
        <Heading level={3}>Architecture Governance</Heading>
        <SegmentedControl
          label="Governance section"
          size="sm"
          value={tab}
          onChange={(v) => setTab(v as "nfrs" | "capacity" | "adrs")}
          aria-label="Governance section"
        >
          <SegmentedControlItem value="nfrs" label={`NFRs (${model.nfrs.length})`} />
          <SegmentedControlItem value="capacity" label={`Capacity (${model.capacityEstimates.length})`} />
          <SegmentedControlItem value="adrs" label={`ADRs (${model.adrs.length})`} />
        </SegmentedControl>
      </HStack>

      {tab === "nfrs" && (
        <VStack gap={3} width="100%">
          {!isReadonly && (
            <Card padding={3}>
              <HStack gap={2} align="end" wrap="wrap">
                <TextInput label="NFR Title" size="sm" value={nfrTitle} onChange={setNfrTitle} placeholder="e.g., Offline 72h Queue, PCI Residency" />
                <Selector
                  label="Category"
                  size="sm"
                  options={NFR_CATEGORY_CATALOG.map((c) => ({ value: c.value, label: c.label }))}
                  value={nfrCategory}
                  onChange={(v) => typeof v === "string" && setNfrCategory(v as NfrCategory)}
                />
                <TextInput label="Target Metric" size="sm" value={nfrTarget} onChange={setNfrTarget} placeholder="P99 < 250ms, RPO < 5m" />
                <Selector
                  label="Priority"
                  size="sm"
                  options={[
                    { value: "must", label: "MUST" },
                    { value: "should", label: "SHOULD" },
                    { value: "could", label: "COULD" },
                  ]}
                  value={nfrPriority}
                  onChange={(v) => typeof v === "string" && setNfrPriority(v as NfrPriority)}
                />
                <Button label="Add NFR" size="sm" variant="primary" isDisabled={!nfrTitle.trim() || !nfrTarget.trim()} onClick={() => void handleAddNfr()} />
              </HStack>
            </Card>
          )}
          {model.nfrs.map((nfr) => (
            <Card key={nfr.id} padding={3}>
              <VStack gap={1}>
                <HStack gap={2} align="center" wrap="wrap">
                  <Token label={nfr.category} size="sm" color="blue" />
                  <Token label={nfr.priority.toUpperCase()} size="sm" color="default" />
                  <Text type="body" weight="semibold">
                    {nfr.title}
                  </Text>
                  <Token label={nfr.targetMetric} size="sm" color="default" />
                </HStack>
                {nfr.rationale && (
                  <Text type="supporting" color="secondary">
                    {nfr.rationale}
                  </Text>
                )}
                {nfr.linkedElementIds.length > 0 && (
                  <HStack gap={1} wrap="wrap">
                    {nfr.linkedElementIds.map((id) => (
                      <Button
                        key={id}
                        label={elById.get(id)?.name ?? id}
                        size="sm"
                        variant="ghost"
                        onClick={() => onSelectElement(id)}
                      />
                    ))}
                  </HStack>
                )}
              </VStack>
            </Card>
          ))}
        </VStack>
      )}

      {tab === "capacity" && (
        <VStack gap={3} width="100%">
          {!isReadonly && (
            <Card padding={3}>
              <VStack gap={2} width="100%">
                <HStack gap={2} align="end" wrap="wrap" width="100%">
                  <TextInput label="Workload Name" size="sm" value={capName} onChange={setCapName} placeholder="e.g., Telemetry Ingest, LLM Copilot, Offline Mobile" />
                  <Selector
                    label="Workload Model"
                    size="sm"
                    options={CAPACITY_WORKLOAD_MODELS.map((m) => ({ value: m.value, label: m.label }))}
                    value={capModel}
                    onChange={(v) => typeof v === "string" && handleModelChange(v as CapacityWorkloadModel)}
                  />
                </HStack>
                <HStack gap={2} align="end" wrap="wrap" width="100%">
                  {Object.entries(capFields).map(([fieldKey, fieldVal]) => (
                    <TextInput
                      key={fieldKey}
                      label={FIELD_LABELS[fieldKey] ?? fieldKey}
                      size="sm"
                      value={fieldVal}
                      onChange={(val) => setCapFields((prev) => ({ ...prev, [fieldKey]: val }))}
                    />
                  ))}
                  <Button label="Calculate & Save" size="sm" variant="primary" isDisabled={!capName.trim()} onClick={() => void handleAddCapacity()} />
                </HStack>
              </VStack>
            </Card>
          )}
          {model.capacityEstimates.map((cap) => {
            const wm = cap.workloadModel ?? "user_traffic";
            const modelMeta = CAPACITY_WORKLOAD_MODELS.find((m) => m.value === wm);
            const metricEntries = Object.entries(cap.computedMetrics ?? {});
            return (
              <Card key={cap.id} padding={3}>
                <VStack gap={2} width="100%">
                  <HStack justify="between" align="center" width="100%" wrap="wrap" gap={2}>
                    <HStack gap={2} align="center">
                      <Text type="body" weight="semibold">
                        {cap.name}
                      </Text>
                      <Token label={modelMeta?.label ?? wm} size="sm" color="blue" />
                    </HStack>
                    <Text type="supporting" color="secondary">
                      {wm === "user_traffic"
                        ? `${cap.dau.toLocaleString()} DAU · ${cap.requestsPerUserPerDay} req/user · ${cap.peakMultiplier}x peak · R:W ${cap.readWriteRatio}`
                        : Object.entries(cap.inputs ?? {})
                            .map(([k, v]) => `${FIELD_LABELS[k] ?? k}: ${v}`)
                            .join(" · ")}
                    </Text>
                  </HStack>
                  <HStack gap={2} wrap="wrap">
                    {wm === "user_traffic" ? (
                      <>
                        <Token label={`Avg: ${cap.computedAvgRps} RPS`} size="sm" color="default" />
                        <Token label={`Peak: ${cap.computedPeakRps} RPS`} size="sm" color="blue" />
                        <Token label={`Ingress: ${cap.computedIngressMbps} Mbps`} size="sm" color="default" />
                        <Token label={`Egress: ${cap.computedEgressMbps} Mbps`} size="sm" color="default" />
                        <Token label={`Daily: ${cap.computedDailyStorageGb} GB`} size="sm" color="default" />
                        <Token label={`${cap.retentionYears}y Storage: ${cap.computedTotalStorageGb} GB`} size="sm" color="default" />
                        <Token label={`Hot Cache: ${cap.computedCacheGb} GB`} size="sm" color="default" />
                      </>
                    ) : (
                      metricEntries.map(([mk, mv]) => (
                        <Token key={mk} label={`${mk}: ${mv}`} size="sm" color="default" />
                      ))
                    )}
                  </HStack>
                </VStack>
              </Card>
            );
          })}
        </VStack>
      )}

      {tab === "adrs" && (
        <VStack gap={3} width="100%">
          {!isReadonly && (
            <Card padding={3}>
              <VStack gap={2}>
                <HStack gap={2} align="end" wrap="wrap">
                  <TextInput label="ADR Title" size="sm" value={adrTitle} onChange={setAdrTitle} placeholder="Adopt Kafka for async order fanout" />
                  <Selector
                    label="Status"
                    size="sm"
                    options={[
                      { value: "proposed", label: "Proposed" },
                      { value: "accepted", label: "Accepted" },
                      { value: "deprecated", label: "Deprecated" },
                      { value: "superseded", label: "Superseded" },
                    ]}
                    value={adrStatus}
                    onChange={(v) => typeof v === "string" && setAdrStatus(v as AdrStatus)}
                  />
                  <Button label="Create ADR" size="sm" variant="primary" isDisabled={!adrTitle.trim()} onClick={() => void handleAddAdr()} />
                </HStack>
                <TextArea label="Context" width="100%" value={adrContext} onChange={setAdrContext} />
                <TextArea label="Decision" width="100%" value={adrDecision} onChange={setAdrDecision} />
                <TextArea label="Consequences" width="100%" value={adrConsequences} onChange={setAdrConsequences} />
              </VStack>
            </Card>
          )}
          {model.adrs.map((adr) => (
            <Card key={adr.id} padding={3}>
              <VStack gap={1}>
                <HStack gap={2} align="center" wrap="wrap">
                  <Token label={`ADR-${String(adr.adrNumber).padStart(3, "0")}`} size="sm" color="blue" />
                  <Token label={adr.status.toUpperCase()} size="sm" color="default" />
                  <Text type="body" weight="semibold">
                    {adr.title}
                  </Text>
                </HStack>
                {adr.context && (
                  <Text type="supporting" color="secondary">
                    Context: {adr.context}
                  </Text>
                )}
                {adr.decision && <Text type="supporting">Decision: {adr.decision}</Text>}
                {adr.consequences && (
                  <Text type="supporting" color="secondary">
                    Consequences: {adr.consequences}
                  </Text>
                )}
              </VStack>
            </Card>
          ))}
        </VStack>
      )}
    </VStack>
  );
}
