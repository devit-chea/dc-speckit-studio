import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Divider } from "@astryxdesign/core/Divider";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack } from "@astryxdesign/core/HStack";
import { Selector } from "@astryxdesign/core/Selector";
import { Text } from "@astryxdesign/core/Text";
import { TextArea } from "@astryxdesign/core/TextArea";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Token } from "@astryxdesign/core/Token";
import { VStack } from "@astryxdesign/core/VStack";
import {
  getDefaultSubtypeForKind,
  getSubtypesForKind,
  isSubtypeValidForKind,
  type CanonicalSystemDesignDocument,
  type CriticalityTier,
  type ElementKind,
  type ElementSubtype,
  type SdDiagnostic,
  type SystemDesignMutationOp,
} from "@speckit-studio/client/browser";
import { useEffect, useState } from "react";
import { formatError } from "../../api";

export interface SdElementInspectorProps {
  model: CanonicalSystemDesignDocument;
  selectedElementId: string | null;
  diagnostics: readonly SdDiagnostic[];
  isReadonly: boolean;
  onSelectElement: (id: string) => void;
  onApplyOperations: (
    ops: SystemDesignMutationOp[],
    opts?: { label?: string; confirmDestructive?: boolean },
  ) => Promise<unknown>;
  onRequestDeleteElement: (elementId: string) => void;
  onOpenManageDeployments?: (elementId: string) => void;
}

export function SdElementInspector(props: SdElementInspectorProps) {
  const { model, selectedElementId, diagnostics, isReadonly } = props;
  const element = selectedElementId ? (model.elements.find((e) => e.id === selectedElementId) ?? null) : null;

  const [name, setName] = useState("");
  const [kind, setKind] = useState<ElementKind>("container");
  const [subtype, setSubtype] = useState<ElementSubtype>("service");
  const [customStereotype, setCustomStereotype] = useState("");
  const [parentElementId, setParentElementId] = useState<string>("");
  const [boundedContextId, setBoundedContextId] = useState<string>("");
  const [trustBoundaryId, setTrustBoundaryId] = useState<string>("");
  const [technology, setTechnology] = useState("");
  const [owner, setOwner] = useState("");
  const [responsibility, setResponsibility] = useState("");
  const [criticality, setCriticality] = useState<CriticalityTier>("medium");
  const [tagsRaw, setTagsRaw] = useState("");
  const [notes, setNotes] = useState("");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!element) return;
    setName(element.name);
    setKind(element.kind);
    setSubtype(element.subtype);
    setCustomStereotype(element.customStereotype ?? "");
    setParentElementId(element.parentElementId ?? "");
    setBoundedContextId(element.boundedContextId ?? "");
    setTrustBoundaryId(element.trustBoundaryId ?? "");
    setTechnology(element.technology);
    setOwner(element.owner);
    setResponsibility(element.responsibility);
    setCriticality(element.criticality);
    setTagsRaw((element.tags ?? []).join(", "));
    setNotes(element.notes);
    setSaveError(null);
  }, [element]);

  if (!element) {
    return (
      <VStack gap={2} padding={4}>
        <Heading level={4}>Detail Inspector</Heading>
        <Text type="supporting" color="secondary">
          Select any architecture element on the canvas, catalog, or search results to inspect and edit its metadata,
          incoming/outgoing relationships, deployment placements, participating runtime flows, linked NFRs, ADRs, and
          architecture-as-code snippet.
        </Text>
      </VStack>
    );
  }

  const outgoing = model.relationships.filter((r) => r.sourceElementId === element.id);
  const incoming = model.relationships.filter((r) => r.targetElementId === element.id);
  const placements = model.deploymentPlacements.filter((p) => p.elementId === element.id);
  const linkedNfrs = model.nfrs.filter((n) => n.linkedElementIds.includes(element.id));
  const linkedAdrs = model.adrs.filter((a) => a.linkedElementIds.includes(element.id));
  const participatingFlows = model.runtimeFlows.filter((f) =>
    f.steps.some((s) => s.sourceElementId === element.id || s.targetElementId === element.id),
  );
  const elDiagnostics = diagnostics.filter((d) => d.entityId === element.id);
  const elName = (id: string) => model.elements.find((e) => e.id === id)?.name ?? id;

  const subtypeOptions = getSubtypesForKind(kind, model.profiles ?? []);
  const validParents = model.elements.filter((e) => {
    if (e.id === element.id) return false;
    if (kind === "actor" || kind === "external_system") return false;
    if (kind === "system") return e.kind === "system";
    if (kind === "container") return e.kind === "system" || e.kind === "container";
    return e.kind === "container" || e.kind === "component";
  });

  const handleKindChange = (nextKind: ElementKind) => {
    setKind(nextKind);
    if (!isSubtypeValidForKind(nextKind, subtype)) {
      setSubtype(getDefaultSubtypeForKind(nextKind));
    }
    if (nextKind === "actor" || nextKind === "external_system") {
      setParentElementId("");
    }
  };

  const handleSave = async () => {
    if (isReadonly) return;
    setIsSaving(true);
    setSaveError(null);
    const tags = tagsRaw
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);
    try {
      await props.onApplyOperations(
        [
          {
            op: "update_element",
            keyOrId: element.id,
            name: name.trim() || element.name,
            kind,
            subtype,
            customStereotype: customStereotype.trim(),
            parentKeyOrId: parentElementId || null,
            boundedContextKeyOrId: boundedContextId || null,
            trustBoundaryKeyOrId: trustBoundaryId || null,
            technology,
            owner,
            responsibility,
            criticality,
            tags,
            notes,
          },
        ],
        { label: `Update ${element.name}` },
      );
    } catch (err) {
      setSaveError(formatError(err));
    } finally {
      setIsSaving(false);
    }
  };

  const stereotypeAttr = element.customStereotype ? ` stereotype="${element.customStereotype}"` : "";
  const dslPreview = `element ${element.key} "${element.name}" kind=${element.kind} subtype=${element.subtype}${stereotypeAttr} criticality=${element.criticality}${element.technology ? ` tech="${element.technology}"` : ""}`;

  return (
    <VStack gap={3} padding={4} width="100%" aria-label={`Detail inspector for ${element.name}`}>
      <HStack justify="between" align="center" width="100%">
        <VStack gap={1}>
          <Heading level={4}>{element.name}</Heading>
          <HStack gap={1} wrap="wrap">
            <Token label={element.key} size="sm" color="default" />
            <Token
              label={element.customStereotype || (element.subtype !== "default" ? element.subtype : element.kind)}
              size="sm"
              color="blue"
            />
          </HStack>
        </VStack>
        {!isReadonly && (
          <Button
            label="Delete"
            size="sm"
            variant="destructive"
            onClick={() => props.onRequestDeleteElement(element.id)}
          />
        )}
      </HStack>

      {saveError && <Banner status="error" title="Could not update element" description={saveError} />}

      {elDiagnostics.map((d) => (
        <Banner
          key={d.id}
          status={d.severity === "error" ? "error" : "warning"}
          title={d.code}
          description={`${d.message} ${d.suggestion}`}
        />
      ))}

      <TextInput label="Name" size="sm" width="100%" value={name} isDisabled={isReadonly} onChange={setName} />

      <HStack gap={2} wrap="wrap" width="100%">
        <Selector
          label="C4 Kind"
          size="sm"
          options={[
            { value: "actor", label: "Actor / Persona" },
            { value: "system", label: "Software System" },
            { value: "container", label: "Container" },
            { value: "component", label: "Component" },
            { value: "external_system", label: "External System" },
          ]}
          value={kind}
          isDisabled={isReadonly}
          onChange={(v) => typeof v === "string" && handleKindChange(v as ElementKind)}
        />
        <Selector
          label="Subtype"
          size="sm"
          options={subtypeOptions.map((s) => ({
            value: s.value,
            label: s.category === "General" ? s.label : `${s.label} (${s.category})`,
          }))}
          value={subtype}
          isDisabled={isReadonly}
          onChange={(v) => typeof v === "string" && setSubtype(v as ElementSubtype)}
        />
      </HStack>

      <TextInput
        label="Custom Stereotype"
        size="sm"
        width="100%"
        value={customStereotype}
        isDisabled={isReadonly}
        placeholder="Optional custom label (e.g., SWIFT Gateway, HSM)"
        onChange={setCustomStereotype}
      />

      {validParents.length > 0 && (
        <Selector
          label="Parent Element"
          size="sm"
          options={[
            { value: "", label: "Top-level (no parent)" },
            ...validParents.map((p) => ({ value: p.id, label: `${p.name} (${p.kind})` })),
          ]}
          value={parentElementId}
          isDisabled={isReadonly}
          onChange={(v) => typeof v === "string" && setParentElementId(v)}
        />
      )}

      {model.boundedContexts.length > 0 && (
        <Selector
          label="Bounded Context"
          size="sm"
          options={[
            { value: "", label: "None" },
            ...model.boundedContexts.map((b) => ({ value: b.id, label: b.name })),
          ]}
          value={boundedContextId}
          isDisabled={isReadonly}
          onChange={(v) => typeof v === "string" && setBoundedContextId(v)}
        />
      )}

      {model.trustBoundaries.length > 0 && (
        <Selector
          label="Trust Boundary"
          size="sm"
          options={[
            { value: "", label: "None" },
            ...model.trustBoundaries.map((t) => ({ value: t.id, label: `${t.name} (${t.securityTier})` })),
          ]}
          value={trustBoundaryId}
          isDisabled={isReadonly}
          onChange={(v) => typeof v === "string" && setTrustBoundaryId(v)}
        />
      )}

      <TextInput
        label="Technology"
        size="sm"
        width="100%"
        value={technology}
        isDisabled={isReadonly}
        onChange={setTechnology}
      />
      <TextInput label="Owner / Team" size="sm" width="100%" value={owner} isDisabled={isReadonly} onChange={setOwner} />
      <Selector
        label="Criticality"
        size="sm"
        options={[
          { value: "critical", label: "Critical" },
          { value: "high", label: "High" },
          { value: "medium", label: "Medium" },
          { value: "low", label: "Low" },
        ]}
        value={criticality}
        isDisabled={isReadonly}
        onChange={(v) => {
          if (typeof v === "string") setCriticality(v as CriticalityTier);
        }}
      />
      <TextInput
        label="Tags (comma-separated)"
        size="sm"
        width="100%"
        value={tagsRaw}
        isDisabled={isReadonly}
        onChange={setTagsRaw}
      />
      <TextArea
        label="Responsibility"
        width="100%"
        value={responsibility}
        isDisabled={isReadonly}
        onChange={setResponsibility}
      />
      <TextArea label="Markdown Notes" width="100%" value={notes} isDisabled={isReadonly} onChange={setNotes} />

      {!isReadonly && (
        <Button label={isSaving ? "Saving…" : "Save Element"} variant="primary" size="sm" onClick={() => void handleSave()} />
      )}

      <Divider />
      <VStack gap={1} width="100%">
        <Text type="supporting" weight="semibold">
          Outgoing Relationships ({outgoing.length})
        </Text>
        {outgoing.map((r) => (
          <Button
            key={r.id}
            label={`→ ${elName(r.targetElementId)}: ${r.label}${r.protocol ? ` [${r.protocol}]` : ""}`}
            size="sm"
            variant="ghost"
            onClick={() => props.onSelectElement(r.targetElementId)}
          />
        ))}
        <Text type="supporting" weight="semibold">
          Incoming Relationships ({incoming.length})
        </Text>
        {incoming.map((r) => (
          <Button
            key={r.id}
            label={`← ${elName(r.sourceElementId)}: ${r.label}${r.protocol ? ` [${r.protocol}]` : ""}`}
            size="sm"
            variant="ghost"
            onClick={() => props.onSelectElement(r.sourceElementId)}
          />
        ))}
      </VStack>

      <Divider />
      <VStack gap={1.5} width="100%">
        <HStack justify="between" align="center" width="100%">
          <Text type="supporting" weight="semibold">
            Deployment Placements ({placements.length})
          </Text>
          {!isReadonly && props.onOpenManageDeployments && (
            <Button
              label="Manage"
              size="sm"
              variant="ghost"
              onClick={() => props.onOpenManageDeployments?.(element.id)}
            />
          )}
        </HStack>
        {placements.map((p) => {
          const dn = model.deploymentNodes.find((n) => n.id === p.deploymentNodeId);
          return (
            <Text key={p.id} type="supporting" color="secondary">
              {dn?.name ?? p.deploymentNodeId} · x{p.replicas} ({p.scalingMode})
            </Text>
          );
        })}
        {placements.length === 0 && (
          <Text type="supporting" color="secondary">
            Not placed on any deployment node yet.
          </Text>
        )}
      </VStack>

      {(participatingFlows.length > 0 || linkedNfrs.length > 0 || linkedAdrs.length > 0) && (
        <>
          <Divider />
          <VStack gap={1}>
            {participatingFlows.length > 0 && (
              <Text type="supporting">Flows: {participatingFlows.map((f) => f.name).join(", ")}</Text>
            )}
            {linkedNfrs.length > 0 && (
              <Text type="supporting">NFRs: {linkedNfrs.map((n) => `${n.title} (${n.targetMetric})`).join(", ")}</Text>
            )}
            {linkedAdrs.length > 0 && (
              <Text type="supporting">
                ADRs: {linkedAdrs.map((a) => `ADR-${String(a.adrNumber).padStart(3, "0")} ${a.title}`).join(", ")}
              </Text>
            )}
          </VStack>
        </>
      )}

      <Divider />
      <VStack gap={1} width="100%">
        <Text type="supporting" weight="semibold">
          Architecture DSL Preview
        </Text>
        <TextArea label="Architecture DSL snippet" isLabelHidden width="100%" value={dslPreview} isDisabled onChange={() => {}} />
      </VStack>
    </VStack>
  );
}
