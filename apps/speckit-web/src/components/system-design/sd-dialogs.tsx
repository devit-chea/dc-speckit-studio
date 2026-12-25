import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { Divider } from "@astryxdesign/core/Divider";
import { FileInput } from "@astryxdesign/core/FileInput";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { Layout, LayoutContent, LayoutFooter } from "@astryxdesign/core/Layout";
import { MetadataList, MetadataListItem } from "@astryxdesign/core/MetadataList";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Selector } from "@astryxdesign/core/Selector";
import { Text } from "@astryxdesign/core/Text";
import { TextArea } from "@astryxdesign/core/TextArea";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Token } from "@astryxdesign/core/Token";
import { VStack } from "@astryxdesign/core/VStack";
import {
  MAX_SD_ARCHIVE_BYTES,
  SYSTEM_PROFILES,
  getDefaultSubtypeForKind,
  getSubtypesForKind,
  type ArchitectureViewDocument,
  type BrowserSystemDesignClient,
  type CanonicalSystemDesignDocument,
  type CriticalityTier,
  type ElementKind,
  type ElementSubtype,
  type SdArchiveImportPreview,
  type SdDeletionPreview,
  type SdExportFormat,
  type SdImportFormat,
  type SdImportPreview,
  type SdProjectSummary,
  type SystemDesignMutationOp,
  type SystemProfile,
  type ViewType,
} from "@speckit-studio/client/browser";
import { Download, Package, Upload } from "lucide-react";
import { useEffect, useState } from "react";
import { formatError } from "../../api";
import {
  buildArchiveInventorySummary,
  detectUploadFormat,
  validateClientArchiveFile,
} from "./sd-archive-import-dialog";
import { resolveViewElementIds } from "./sd-canvas-state";
import { renderSystemDesignSvg, triggerSvgAsPngDownload, triggerTextDownload } from "./sd-svg-export";

export function CreateSdProjectDialog(props: {
  isOpen: boolean;
  client: BrowserSystemDesignClient | null;
  onOpenChange: (open: boolean) => void;
  onCreated: (projectId: string) => void;
}) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [profiles, setProfiles] = useState<SystemProfile[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  const toggleProfile = (profile: SystemProfile) => {
    setProfiles((prev) =>
      prev.includes(profile) ? prev.filter((p) => p !== profile) : [...prev, profile],
    );
  };

  const handleSubmit = async () => {
    if (!props.client || !name.trim()) return;
    setIsBusy(true);
    setError(null);
    try {
      const res = await props.client.createSystemDesignProject({
        name: name.trim(),
        description: description.trim(),
        profiles,
      });
      setName("");
      setDescription("");
      setProfiles([]);
      props.onOpenChange(false);
      props.onCreated(res.project.id);
    } catch (err) {
      setError(formatError(err));
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <Dialog isOpen={props.isOpen} onOpenChange={props.onOpenChange} width={540} padding={5}>
      <Layout
        defaultHasDividers
        header={<DialogHeader title="New System Design Project" onOpenChange={props.onOpenChange} />}
        content={
          <LayoutContent>
            <VStack gap={3}>
              {error && <Banner status="error" title="Could not create project" description={error} />}
              <TextInput label="Project Name" width="100%" value={name} onChange={setName} placeholder="e.g., Global Payments Platform" onEnter={() => void handleSubmit()} />
              <TextArea label="Description (optional)" width="100%" value={description} onChange={setDescription} placeholder="Scope, scale goals, and business context" />
              <VStack gap={1.5} width="100%">
                <Text type="supporting" weight="semibold">
                  System Profiles (optional — combine multiple for hybrid systems)
                </Text>
                <HStack gap={1.5} wrap="wrap" width="100%">
                  {SYSTEM_PROFILES.map((p) => (
                    <Button
                      key={p.id}
                      label={p.label}
                      size="sm"
                      variant={profiles.includes(p.id) ? "primary" : "secondary"}
                      onClick={() => toggleProfile(p.id)}
                    />
                  ))}
                </HStack>
              </VStack>
            </VStack>
          </LayoutContent>
        }
        footer={
          <LayoutFooter>
            <HStack justify="end" gap={2}>
              <Button label="Cancel" variant="ghost" onClick={() => props.onOpenChange(false)} />
              <Button label={isBusy ? "Creating…" : "Create Project"} variant="primary" isDisabled={!name.trim() || isBusy} onClick={() => void handleSubmit()} />
            </HStack>
          </LayoutFooter>
        }
      />
    </Dialog>
  );
}

export function DeleteSdProjectDialog(props: {
  project: SdProjectSummary | null;
  client: BrowserSystemDesignClient | null;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const [preview, setPreview] = useState<SdDeletionPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  useEffect(() => {
    if (!props.project || !props.client) {
      setPreview(null);
      return;
    }
    void props.client
      .getSystemDesignDeletionPreview(props.project.id)
      .then((res) => setPreview(res.preview))
      .catch(() => setPreview(null));
  }, [props.project, props.client]);

  if (!props.project) return null;

  const handleConfirm = async () => {
    if (!props.client || !props.project) return;
    setIsBusy(true);
    setError(null);
    try {
      await props.client.deleteSystemDesignProject(props.project.id, true);
      props.onClose();
      props.onDeleted();
    } catch (err) {
      setError(formatError(err));
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <Dialog isOpen onOpenChange={(o) => !o && props.onClose()} width={500} padding={5}>
      <Layout
        defaultHasDividers
        header={<DialogHeader title={`Delete "${props.project.name}"?`} onOpenChange={() => props.onClose()} />}
        content={
          <LayoutContent>
            <VStack gap={3}>
              {error && <Banner status="error" title="Deletion failed" description={error} />}
              <Banner
                status="warning"
                title="Permanent isolated workspace removal"
                description={
                  preview
                    ? `This will permanently delete ${preview.counts.elements} elements, ${preview.counts.relationships} relationships, ${preview.counts.views} views, ${preview.counts.flows} flows, ${preview.counts.adrs} ADRs, ${preview.counts.snapshots} snapshots, and ${preview.counts.conversations} conversations.`
                    : `This will permanently delete "${props.project.name}" and all associated architecture data.`
                }
              />
            </VStack>
          </LayoutContent>
        }
        footer={
          <LayoutFooter>
            <HStack justify="end" gap={2}>
              <Button label="Cancel" variant="ghost" onClick={props.onClose} />
              <Button label={isBusy ? "Deleting…" : "Confirm Delete"} variant="destructive" isDisabled={isBusy} onClick={() => void handleConfirm()} />
            </HStack>
          </LayoutFooter>
        }
      />
    </Dialog>
  );
}

export function CreateElementDialog(props: {
  isOpen: boolean;
  model?: CanonicalSystemDesignDocument | null;
  onOpenChange: (open: boolean) => void;
  onCreate: (ops: SystemDesignMutationOp[]) => Promise<unknown>;
}) {
  const [name, setName] = useState("");
  const [kind, setKind] = useState<ElementKind>("container");
  const [subtype, setSubtype] = useState<ElementSubtype>("service");
  const [customStereotype, setCustomStereotype] = useState("");
  const [parentKeyOrId, setParentKeyOrId] = useState<string>("");
  const [boundedContextKeyOrId, setBoundedContextKeyOrId] = useState<string>("");
  const [trustBoundaryKeyOrId, setTrustBoundaryKeyOrId] = useState<string>("");
  const [technology, setTechnology] = useState("");
  const [owner, setOwner] = useState("");
  const [criticality, setCriticality] = useState<CriticalityTier>("medium");
  const [tagsRaw, setTagsRaw] = useState("");
  const [responsibility, setResponsibility] = useState("");
  const [error, setError] = useState<string | null>(null);

  const subtypeOptions = getSubtypesForKind(kind, props.model?.profiles ?? []);
  const validParents = (props.model?.elements ?? []).filter((e) => {
    if (kind === "actor" || kind === "external_system") return false;
    if (kind === "system") return e.kind === "system";
    if (kind === "container") return e.kind === "system" || e.kind === "container";
    return e.kind === "container" || e.kind === "component";
  });

  const handleKindChange = (nextKind: ElementKind) => {
    setKind(nextKind);
    setSubtype(getDefaultSubtypeForKind(nextKind));
    setParentKeyOrId("");
  };

  const handleCreate = async () => {
    if (!name.trim()) return;
    const key =
      name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "")
        .slice(0, 48) || `el_${Date.now().toString(36)}`;
    const tags = tagsRaw
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);
    setError(null);
    try {
      await props.onCreate([
        {
          op: "create_element",
          key,
          name: name.trim(),
          kind,
          subtype,
          ...(customStereotype.trim() ? { customStereotype: customStereotype.trim() } : {}),
          parentKeyOrId: parentKeyOrId || null,
          boundedContextKeyOrId: boundedContextKeyOrId || null,
          trustBoundaryKeyOrId: trustBoundaryKeyOrId || null,
          technology: technology.trim(),
          owner: owner.trim(),
          criticality,
          tags,
          responsibility: responsibility.trim(),
        },
      ]);
      setName("");
      setCustomStereotype("");
      setParentKeyOrId("");
      setBoundedContextKeyOrId("");
      setTrustBoundaryKeyOrId("");
      setTechnology("");
      setOwner("");
      setCriticality("medium");
      setTagsRaw("");
      setResponsibility("");
      props.onOpenChange(false);
    } catch (err) {
      setError(formatError(err));
    }
  };

  return (
    <Dialog isOpen={props.isOpen} onOpenChange={props.onOpenChange} width={580} padding={5}>
      <Layout
        defaultHasDividers
        header={<DialogHeader title="Add Architecture Element" onOpenChange={props.onOpenChange} />}
        content={
          <LayoutContent>
            <VStack gap={3} width="100%">
              {error && <Banner status="error" title="Could not add element" description={error} />}
              <TextInput label="Name" width="100%" value={name} onChange={setName} placeholder="e.g., Order Service, Field Mobile App, IoT Gateway" />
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
                  onChange={(v) => typeof v === "string" && setSubtype(v as ElementSubtype)}
                />
              </HStack>
              <TextInput
                label="Custom Stereotype (optional)"
                size="sm"
                width="100%"
                value={customStereotype}
                onChange={setCustomStereotype}
                placeholder="e.g., SWIFT Gateway, FPGA Controller, Smart Contract"
              />
              <HStack gap={2} wrap="wrap" width="100%">
                {validParents.length > 0 && (
                  <Selector
                    label="Parent Element (optional)"
                    size="sm"
                    options={[
                      { value: "", label: "Top-level (no parent)" },
                      ...validParents.map((p) => ({ value: p.id, label: `${p.name} (${p.kind})` })),
                    ]}
                    value={parentKeyOrId}
                    onChange={(v) => typeof v === "string" && setParentKeyOrId(v)}
                  />
                )}
                {(props.model?.boundedContexts ?? []).length > 0 && (
                  <Selector
                    label="Bounded Context"
                    size="sm"
                    options={[
                      { value: "", label: "None" },
                      ...(props.model?.boundedContexts ?? []).map((b) => ({ value: b.id, label: b.name })),
                    ]}
                    value={boundedContextKeyOrId}
                    onChange={(v) => typeof v === "string" && setBoundedContextKeyOrId(v)}
                  />
                )}
                {(props.model?.trustBoundaries ?? []).length > 0 && (
                  <Selector
                    label="Trust Boundary"
                    size="sm"
                    options={[
                      { value: "", label: "None" },
                      ...(props.model?.trustBoundaries ?? []).map((t) => ({
                        value: t.id,
                        label: `${t.name} (${t.securityTier})`,
                      })),
                    ]}
                    value={trustBoundaryKeyOrId}
                    onChange={(v) => typeof v === "string" && setTrustBoundaryKeyOrId(v)}
                  />
                )}
              </HStack>
              <HStack gap={2} wrap="wrap" width="100%">
                <TextInput label="Technology" size="sm" value={technology} onChange={setTechnology} placeholder="e.g., Go, Flutter, SQLCipher, FreeRTOS" />
                <TextInput label="Owner / Team" size="sm" value={owner} onChange={setOwner} placeholder="e.g., Core Platform" />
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
                  onChange={(v) => typeof v === "string" && setCriticality(v as CriticalityTier)}
                />
              </HStack>
              <TextInput
                label="Tags (comma-separated, optional)"
                size="sm"
                width="100%"
                value={tagsRaw}
                onChange={setTagsRaw}
                placeholder="e.g., offline-first, pci-scope, tier-1"
              />
              <TextArea label="Responsibility" width="100%" value={responsibility} onChange={setResponsibility} />
            </VStack>
          </LayoutContent>
        }
        footer={
          <LayoutFooter>
            <HStack justify="end" gap={2}>
              <Button label="Cancel" variant="ghost" onClick={() => props.onOpenChange(false)} />
              <Button label="Add Element" variant="primary" isDisabled={!name.trim()} onClick={() => void handleCreate()} />
            </HStack>
          </LayoutFooter>
        }
      />
    </Dialog>
  );
}

export function CreateViewDialog(props: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  onCreate: (input: { name: string; viewType: ViewType }) => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [viewType, setViewType] = useState<ViewType>("container");

  return (
    <Dialog isOpen={props.isOpen} onOpenChange={props.onOpenChange} width={440} padding={5}>
      <Layout
        defaultHasDividers
        header={<DialogHeader title="New Architecture View" onOpenChange={props.onOpenChange} />}
        content={
          <LayoutContent>
            <VStack gap={3}>
              <TextInput label="View Name" width="100%" value={name} onChange={setName} placeholder="e.g., Production AWS Deployment" />
              <Selector
                label="View Type"
                size="sm"
                options={[
                  { value: "context", label: "System Context (L1)" },
                  { value: "container", label: "Container (L2)" },
                  { value: "component", label: "Component (L3)" },
                  { value: "deployment", label: "Deployment Topology" },
                  { value: "flow", label: "Runtime Flow" },
                  { value: "custom", label: "Custom Scoped View" },
                ]}
                value={viewType}
                onChange={(v) => typeof v === "string" && setViewType(v as ViewType)}
              />
            </VStack>
          </LayoutContent>
        }
        footer={
          <LayoutFooter>
            <HStack justify="end" gap={2}>
              <Button label="Cancel" variant="ghost" onClick={() => props.onOpenChange(false)} />
              <Button
                label="Create View"
                variant="primary"
                isDisabled={!name.trim()}
                onClick={async () => {
                  await props.onCreate({ name: name.trim(), viewType });
                  setName("");
                  props.onOpenChange(false);
                }}
              />
            </HStack>
          </LayoutFooter>
        }
      />
    </Dialog>
  );
}

export function ImportExportDialogs(props: {
  mode: "import" | "export" | null;
  client: BrowserSystemDesignClient;
  projectId: string;
  model: CanonicalSystemDesignDocument;
  activeView: ArchitectureViewDocument | null;
  onExportLivePng?: () => Promise<boolean>;
  onClose: () => void;
  onImported: () => Promise<void>;
}) {
  const [importFormat, setImportFormat] = useState<SdImportFormat>("json");
  const [importText, setImportText] = useState("");
  const [uploadedFile, setUploadedFile] = useState<File | null>(null);
  const [importMode, setImportMode] = useState<"merge" | "replace">("merge");
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [textPreview, setTextPreview] = useState<SdImportPreview | null>(null);
  const [archivePreview, setArchivePreview] = useState<SdArchiveImportPreview | null>(null);
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [isApplyingImport, setIsApplyingImport] = useState(false);

  const [exportFormat, setExportFormat] = useState<SdExportFormat>("markdown");
  const [isExportingArchive, setIsExportingArchive] = useState(false);
  const [isExportingPng, setIsExportingPng] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!props.mode) {
      setUploadedFile(null);
      setImportText("");
      setTextPreview(null);
      setArchivePreview(null);
      setImportMode("merge");
      setConfirmReplace(false);
      setError(null);
    }
  }, [props.mode]);

  if (!props.mode) return null;

  const runPreview = async (format: SdImportFormat, content: string) => {
    if (!content.trim()) return;
    setError(null);
    setTextPreview(null);
    setArchivePreview(null);
    setIsPreviewing(true);
    try {
      if (format === "json") {
        const res = await props.client.previewSystemDesignProjectImport({ content });
        setArchivePreview(res.preview);
      } else {
        const res = await props.client.previewSystemDesignImport(props.projectId, {
          format,
          content,
        });
        setTextPreview(res.preview);
      }
    } catch (err) {
      setError(formatError(err));
    } finally {
      setIsPreviewing(false);
    }
  };

  const handleUploadFile = async (files: File | File[] | null) => {
    const file = Array.isArray(files) ? (files[0] ?? null) : files;
    setUploadedFile(file);
    setError(null);
    setTextPreview(null);
    setArchivePreview(null);
    setConfirmReplace(false);
    if (!file) return;

    const sizeError = validateClientArchiveFile(file);
    if (sizeError) {
      setError(sizeError);
      return;
    }

    try {
      const content = await file.text();
      const detected = detectUploadFormat(file.name, content);
      const nextFormat: SdImportFormat = detected === "archive" ? "json" : detected;
      setImportFormat(nextFormat);
      setImportText(content);
      await runPreview(nextFormat, content);
    } catch (err) {
      setError(formatError(err));
    }
  };

  const handleApplyImport = async () => {
    setError(null);
    setIsApplyingImport(true);
    try {
      if (importFormat === "json") {
        await props.client.importSystemDesignArchiveIntoProject(props.projectId, {
          content: importText,
          mode: importMode,
          expectedRevision: props.model.revision,
          confirmDestructive: importMode === "replace" ? confirmReplace : false,
        });
      } else {
        await props.client.applySystemDesignImport(props.projectId, {
          format: importFormat,
          content: importText,
          mode: "merge",
          expectedRevision: props.model.revision,
        });
      }
      await props.onImported();
      props.onClose();
    } catch (err) {
      setError(formatError(err));
    } finally {
      setIsApplyingImport(false);
    }
  };

  if (props.mode === "import") {
    const isArchiveMode = importFormat === "json";
    const canApply = isArchiveMode
      ? Boolean(archivePreview?.valid) && (importMode === "merge" || confirmReplace)
      : Boolean(textPreview && textPreview.operations.length > 0);

    return (
      <Dialog isOpen onOpenChange={(o) => !o && props.onClose()} width={680} padding={5}>
        <Layout
          defaultHasDividers
          header={<DialogHeader title="Import Project Archive or Architecture Text" onOpenChange={() => props.onClose()} />}
          content={
            <LayoutContent>
              <VStack gap={3} width="100%">
                {error && <Banner status="error" title="Import failed" description={error} />}

                <FileInput
                  label="Upload File (.sdproj.json, .json, .sdsl, or .mmd)"
                  description="Drop a Portable Project Archive or architecture file here, or paste text below. Max size: 20 MB."
                  mode="dropzone"
                  accept=".sdproj.json,.json,.sdsl,.mmd,application/json,text/plain"
                  maxSize={MAX_SD_ARCHIVE_BYTES}
                  width="100%"
                  value={uploadedFile}
                  isLoading={isPreviewing}
                  isDisabled={isApplyingImport}
                  placeholder="Drop a .sdproj.json archive, .sdsl, or .mmd file here"
                  onChange={(files) => void handleUploadFile(files)}
                />

                <Selector
                  label="Source Format"
                  size="sm"
                  options={[
                    { value: "json", label: "Portable Project Archive / JSON (.sdproj.json, .json)" },
                    { value: "sdsl", label: "Architecture DSL (.sdsl)" },
                    { value: "mermaid", label: "Mermaid C4 / Flowchart (.mmd)" },
                  ]}
                  value={importFormat}
                  onChange={(v) => {
                    if (typeof v === "string") {
                      setImportFormat(v as SdImportFormat);
                      setTextPreview(null);
                      setArchivePreview(null);
                      setConfirmReplace(false);
                    }
                  }}
                />

                {!uploadedFile && (
                  <TextArea
                    label="Or Paste Architecture Source"
                    width="100%"
                    rows={7}
                    value={importText}
                    onChange={(val) => {
                      setImportText(val);
                      setTextPreview(null);
                      setArchivePreview(null);
                    }}
                  />
                )}

                {isArchiveMode && archivePreview && (
                  <VStack gap={3} width="100%">
                    <Divider />
                    {archivePreview.errors.length > 0 && (
                      <Banner
                        status="error"
                        title={`Validation failed (${archivePreview.errors.length} error${archivePreview.errors.length === 1 ? "" : "s"})`}
                        description={archivePreview.errors
                          .map((e) => `${e.path ? `[${e.path}] ` : ""}${e.message}`)
                          .join(" · ")}
                      />
                    )}

                    {archivePreview.compatibilityNotices.map((notice, idx) => (
                      <Banner key={idx} status="info" title="Legacy format compatibility" description={notice} />
                    ))}

                    {archivePreview.warnings.length > 0 && (
                      <Banner
                        status="warning"
                        title={`${archivePreview.warnings.length} compatibility warning${archivePreview.warnings.length === 1 ? "" : "s"}`}
                        description={archivePreview.warnings
                          .slice(0, 4)
                          .map((w) => w.message)
                          .join(" · ")}
                      />
                    )}

                    {archivePreview.valid && (
                      <>
                        <HStack gap={1.5} align="center" wrap="wrap">
                          <Text type="body" weight="semibold">
                            {archivePreview.project.name}
                          </Text>
                          <Token
                            label={
                              archivePreview.detectedFormat === "project_archive_v1"
                                ? `Archive v${archivePreview.archiveVersion}`
                                : "Legacy JSON"
                            }
                            size="sm"
                            color="teal"
                          />
                          <Token
                            label={`Current: ${props.model.elements.length} el · ${props.model.views.length} views`}
                            size="sm"
                            color="default"
                          />
                        </HStack>

                        <MetadataList title="Incoming Archive Contents" columns={2} label={{ position: "top" }}>
                          {buildArchiveInventorySummary(archivePreview.inventory).map((item) => (
                            <MetadataListItem key={item.label} label={item.label}>
                              <Text size="sm" hasTabularNumbers>
                                {item.value}
                              </Text>
                            </MetadataListItem>
                          ))}
                        </MetadataList>

                        <VStack gap={2} width="100%">
                          <Text type="supporting" size="sm" weight="semibold">
                            Import Mode
                          </Text>
                          <SegmentedControl
                            label="Import execution mode"
                            size="sm"
                            value={importMode}
                            onChange={(val) => {
                              setImportMode(val as "merge" | "replace");
                              setConfirmReplace(false);
                            }}
                          >
                            <SegmentedControlItem value="merge" label="Non-Destructive Merge" />
                            <SegmentedControlItem value="replace" label="Replace Entire Project" />
                          </SegmentedControl>
                        </VStack>

                        {importMode === "merge" ? (
                          <Banner
                            status="info"
                            title="Lossless key-based merge"
                            description="Updates matching elements, relationships, deployment nodes, flows, and governance by key with full metadata preserved, adds non-colliding incoming views, and keeps unrelated existing elements and views untouched."
                          />
                        ) : (
                          <VStack gap={2} width="100%">
                            <Banner
                              status="warning"
                              title="Destructive full-project replace (safety checkpoint included)"
                              description={`This replaces the entire current working state (${props.model.elements.length} elements, ${props.model.views.length} views, ${props.model.adrs.length} ADRs) with the incoming archive (${archivePreview.inventory.elements} elements, ${archivePreview.inventory.views} views, ${archivePreview.inventory.adrs} ADRs). A restorable "Pre-import safety checkpoint (rev ${props.model.revision})" snapshot will be saved automatically first, and existing local AI conversations remain untouched.`}
                            />
                            <CheckboxInput
                              label="I understand this replaces the current working project state (after saving an automatic safety checkpoint)"
                              value={confirmReplace}
                              onChange={setConfirmReplace}
                            />
                          </VStack>
                        )}
                      </>
                    )}
                  </VStack>
                )}

                {!isArchiveMode && textPreview && (
                  <Banner
                    status={textPreview.skippedStatements.length > 0 ? "warning" : "info"}
                    title={`Parsed ${textPreview.operations.length} operation(s): ${textPreview.summary.elements} elements, ${textPreview.summary.relationships} relationships, ${textPreview.summary.flows} flows, ${textPreview.summary.adrs} ADRs`}
                    description={
                      textPreview.skippedStatements.length > 0
                        ? `Skipped ${textPreview.skippedStatements.length} unrecognized statement(s).`
                        : "Ready to merge non-destructively into this project."
                    }
                  />
                )}
              </VStack>
            </LayoutContent>
          }
          footer={
            <LayoutFooter>
              <HStack justify="end" gap={2}>
                <Button label="Cancel" variant="ghost" isDisabled={isApplyingImport} onClick={props.onClose} />
                {!uploadedFile && (
                  <Button
                    label={isPreviewing ? "Validating…" : "Preview Import"}
                    variant="secondary"
                    isLoading={isPreviewing}
                    isDisabled={!importText.trim() || isPreviewing || isApplyingImport}
                    onClick={() => void runPreview(importFormat, importText)}
                  />
                )}
                <Button
                  label={
                    isApplyingImport
                      ? "Applying…"
                      : isArchiveMode && importMode === "replace"
                        ? "Replace Entire Project"
                        : "Apply Merge"
                  }
                  variant={isArchiveMode && importMode === "replace" ? "destructive" : "primary"}
                  isLoading={isApplyingImport}
                  isDisabled={!canApply || isPreviewing || isApplyingImport}
                  icon={<Icon icon={Upload} size="sm" />}
                  onClick={() => void handleApplyImport()}
                />
              </HStack>
            </LayoutFooter>
          }
        />
      </Dialog>
    );
  }

  const handleDownloadFullArchive = async () => {
    setError(null);
    setIsExportingArchive(true);
    try {
      const res = await props.client.exportSystemDesignArchive(props.projectId);
      triggerTextDownload(
        JSON.stringify(res.archive, null, 2),
        res.filename,
        "application/json;charset=utf-8",
      );
    } catch (err) {
      setError(formatError(err));
    } finally {
      setIsExportingArchive(false);
    }
  };

  const handleDownloadText = async (scoped: boolean) => {
    setError(null);
    try {
      const res = await props.client.exportSystemDesign(props.projectId, {
        format: exportFormat,
        viewId: scoped ? props.activeView?.id : undefined,
      });
      triggerTextDownload(res.export.content, res.export.filename);
    } catch (err) {
      setError(formatError(err));
    }
  };

  const handleDownloadVector = async (asPng: boolean) => {
    setError(null);
    if (asPng && props.onExportLivePng) {
      setIsExportingPng(true);
      try {
        const exported = await props.onExportLivePng();
        if (exported) return;
      } catch (err) {
        setError(formatError(err));
        return;
      } finally {
        setIsExportingPng(false);
      }
    }
    const visibleIds = resolveViewElementIds(props.model, props.activeView);
    const els = props.model.elements.filter((e) => visibleIds.has(e.id));
    const rels = props.model.relationships.filter((r) => visibleIds.has(r.sourceElementId) && visibleIds.has(r.targetElementId));
    const pos = new Map<string, { x: number; y: number }>();
    for (const n of props.activeView?.nodes ?? []) {
      if (n.elementId) pos.set(n.elementId, { x: n.x, y: n.y });
    }
    const svg = renderSystemDesignSvg(`${props.model.name} — ${props.activeView?.name ?? "Full"}`, els, rels, pos);
    const base = `${props.projectId}${props.activeView ? `-${props.activeView.key}` : ""}`;
    if (asPng) await triggerSvgAsPngDownload(svg, `${base}.png`);
    else triggerTextDownload(svg, `${base}.svg`, "image/svg+xml;charset=utf-8");
  };

  return (
    <Dialog isOpen onOpenChange={(o) => !o && props.onClose()} width={560} padding={5}>
      <Layout
        defaultHasDividers
        header={<DialogHeader title="Export Project & Architecture" onOpenChange={() => props.onClose()} />}
        content={
          <LayoutContent>
            <VStack gap={3} width="100%">
              {error && <Banner status="error" title="Export failed" description={error} />}

              <VStack gap={2} width="100%">
                <HStack gap={1.5} align="center">
                  <Icon icon={Package} size="sm" color="accent" />
                  <Text type="body" weight="semibold">
                    Entire Project Backup (.sdproj.json)
                  </Text>
                </HStack>
                <Text type="supporting" size="sm" color="secondary">
                  {`Exports 100% of "${props.model.name}": ${props.model.elements.length} elements, ${props.model.relationships.length} relationships, ${props.model.views.length} views with exact canvas layouts/frames/notes, ${props.model.adrs.length} ADRs, ${props.model.nfrs.length} NFRs, capacity models, diagnostic waivers, version snapshots, and proposal history. Machine-local AI chat sessions are excluded.`}
                </Text>
                <HStack gap={2}>
                  <Button
                    label={isExportingArchive ? "Exporting Archive…" : "Export Entire Project (.sdproj.json)"}
                    variant="primary"
                    size="sm"
                    isLoading={isExportingArchive}
                    isDisabled={isExportingArchive}
                    icon={<Icon icon={Download} size="sm" />}
                    onClick={() => void handleDownloadFullArchive()}
                  />
                </HStack>
              </VStack>

              <Divider />

              <Selector
                label="Documentation & Single-Format Code Export"
                size="sm"
                options={[
                  { value: "markdown", label: "Markdown Technical Design Doc (RFC)" },
                  { value: "sdsl", label: "Architecture DSL (.sdsl)" },
                  { value: "mermaid", label: "Mermaid C4 / Sequence (.mmd)" },
                  { value: "drawio", label: "Draw.io Diagram XML (.drawio)" },
                  { value: "json", label: "View-Scoped / Canonical Model JSON (.json)" },
                ]}
                value={exportFormat}
                onChange={(v) => typeof v === "string" && setExportFormat(v as SdExportFormat)}
              />
              <HStack gap={2} wrap="wrap">
                <Button label="Download Full Project" variant="secondary" size="sm" onClick={() => void handleDownloadText(false)} />
                {props.activeView && (
                  <Button label={`Download View (${props.activeView.name})`} variant="secondary" size="sm" onClick={() => void handleDownloadText(true)} />
                )}
              </HStack>

              <Divider />

              <Text type="supporting" weight="semibold">
                Visual Diagram Exports
              </Text>
              <HStack gap={2}>
                <Button label="Export SVG" variant="secondary" size="sm" onClick={() => void handleDownloadVector(false)} />
                <Button
                  label={isExportingPng ? "Exporting PNG…" : "Export PNG (High-Res)"}
                  variant="secondary"
                  size="sm"
                  isDisabled={isExportingPng}
                  onClick={() => void handleDownloadVector(true)}
                />
              </HStack>
            </VStack>
          </LayoutContent>
        }
        footer={
          <LayoutFooter>
            <HStack justify="end">
              <Button label="Close" variant="ghost" onClick={props.onClose} />
            </HStack>
          </LayoutFooter>
        }
      />
    </Dialog>
  );
}
