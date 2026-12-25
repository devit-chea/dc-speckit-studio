import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { CodeBlock } from "@astryxdesign/core/CodeBlock";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { Divider } from "@astryxdesign/core/Divider";
import { FileInput } from "@astryxdesign/core/FileInput";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { Layout, LayoutContent, LayoutFooter } from "@astryxdesign/core/Layout";
import { MetadataList, MetadataListItem } from "@astryxdesign/core/MetadataList";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Spinner } from "@astryxdesign/core/Spinner";
import { Text } from "@astryxdesign/core/Text";
import { TextArea } from "@astryxdesign/core/TextArea";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Token } from "@astryxdesign/core/Token";
import { VStack } from "@astryxdesign/core/VStack";
import {
  MAX_ERD_ARCHIVE_BYTES,
  type BlastRadiusSummary,
  type BrowserErdClient,
  type ErdArchivePreview,
  type ErdDeletionPreview,
  type ErdExportFormat,
  type ErdImportFormat,
  type ErdImportPreview,
  type ErdProjectSummary,
} from "@speckit-studio/client/browser";
import { Archive, Download } from "lucide-react";
import { useEffect, useState } from "react";
import { formatError } from "../../api";
import { dbmlLanguage } from "./dbml-language";
import {
  buildErdArchiveInventorySummary,
  detectErdUploadFormat,
  validateClientErdArchiveFile,
} from "./erd-archive-import-dialog";

export function CreateErdProjectDialog(props: {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  client: BrowserErdClient | null;
  onCreated: (projectId: string) => void;
}) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  useEffect(() => {
    if (props.isOpen) {
      setName("");
      setDescription("");
      setError(null);
    }
  }, [props.isOpen]);

  const handleSubmit = async () => {
    if (!props.client || !name.trim()) return;
    setIsBusy(true);
    setError(null);
    try {
      const res = await props.client.createErdProject({
        name: name.trim(),
        description: description.trim(),
      });
      props.onOpenChange(false);
      props.onCreated(res.project.id);
    } catch (e) {
      setError(formatError(e));
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <Dialog isOpen={props.isOpen} onOpenChange={props.onOpenChange} width={480} padding={5}>
      <Layout
        defaultHasDividers
        header={<DialogHeader title="New ERD Schema Project" onOpenChange={props.onOpenChange} />}
        content={
          <LayoutContent>
            <VStack gap={4}>
              {error && <Banner status="error" title="Could not create project" description={error} />}
              <Text size="sm" color="secondary">
                Creates an isolated standalone schema workspace with its own entities, domains, sub-diagrams, snapshots,
                and AI design sessions. No Git folder or database connection required.
              </Text>
              <TextInput
                label="Project Name"
                placeholder="e.g. Commerce Platform"
                value={name}
                onChange={setName}
                isRequired
              />
              <TextArea
                label="Description"
                placeholder="Optional scope or architecture notes"
                value={description}
                onChange={setDescription}
                rows={3}
              />
            </VStack>
          </LayoutContent>
        }
        footer={
          <LayoutFooter>
            <HStack gap={2} justify="end">
              <Button label="Cancel" variant="ghost" onClick={() => props.onOpenChange(false)} />
              <Button
                label={isBusy ? "Creating..." : "Create Project"}
                variant="primary"
                isDisabled={!name.trim() || isBusy || !props.client}
                onClick={() => void handleSubmit()}
              />
            </HStack>
          </LayoutFooter>
        }
      />
    </Dialog>
  );
}

export function RenameErdProjectDialog(props: {
  project: ErdProjectSummary | null;
  client: BrowserErdClient | null;
  onClose: () => void;
  onUpdated: () => void;
}) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  useEffect(() => {
    if (props.project) {
      setName(props.project.name);
      setDescription(props.project.description);
      setError(null);
    }
  }, [props.project]);

  if (!props.project) return null;

  const handleSave = async () => {
    if (!props.client || !name.trim()) return;
    setIsBusy(true);
    setError(null);
    try {
      await props.client.updateErdProject(props.project!.id, {
        name: name.trim(),
        description: description.trim(),
      });
      props.onClose();
      props.onUpdated();
    } catch (e) {
      setError(formatError(e));
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <Dialog isOpen onOpenChange={(open) => !open && props.onClose()} width={480} padding={5}>
      <Layout
        defaultHasDividers
        header={<DialogHeader title={`Rename "${props.project.name}"`} onOpenChange={() => props.onClose()} />}
        content={
          <LayoutContent>
            <VStack gap={4}>
              {error && <Banner status="error" title="Rename failed" description={error} />}
              <TextInput label="Project Name" value={name} onChange={setName} isRequired />
              <TextArea label="Description" value={description} onChange={setDescription} rows={3} />
            </VStack>
          </LayoutContent>
        }
        footer={
          <LayoutFooter>
            <HStack gap={2} justify="end">
              <Button label="Cancel" variant="ghost" onClick={props.onClose} />
              <Button
                label={isBusy ? "Saving..." : "Save"}
                variant="primary"
                isDisabled={!name.trim() || isBusy}
                onClick={() => void handleSave()}
              />
            </HStack>
          </LayoutFooter>
        }
      />
    </Dialog>
  );
}

export function DeleteErdProjectDialog(props: {
  project: ErdProjectSummary | null;
  client: BrowserErdClient | null;
  onClose: () => void;
  onDeleted: (projectId: string) => void;
}) {
  const [preview, setPreview] = useState<ErdDeletionPreview | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [confirmText, setConfirmText] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!props.project || !props.client) return;
    let cancelled = false;
    setIsLoading(true);
    setConfirmText("");
    setError(null);
    props.client
      .getErdProjectDeletionPreview(props.project.id)
      .then((res) => {
        if (!cancelled) setPreview(res.preview);
      })
      .catch((e) => {
        if (!cancelled) setError(formatError(e));
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [props.client, props.project]);

  if (!props.project) return null;
  const matchesName = confirmText.trim() === props.project.name;

  const handleDelete = async () => {
    if (!props.client || !matchesName) return;
    setIsDeleting(true);
    setError(null);
    try {
      await props.client.deleteErdProject(props.project!.id, true);
      props.onClose();
      props.onDeleted(props.project!.id);
    } catch (e) {
      setError(formatError(e));
      setIsDeleting(false);
    }
  };

  return (
    <Dialog isOpen onOpenChange={(open) => !open && props.onClose()} width={520} padding={5}>
      <Layout
        defaultHasDividers
        header={<DialogHeader title={`Delete "${props.project.name}"?`} onOpenChange={() => props.onClose()} />}
        content={
          <LayoutContent>
            <VStack gap={4}>
              {error && <Banner status="error" title="Deletion failed" description={error} />}
              <Banner
                status="warning"
                title="Permanent standalone project deletion"
                description="This permanently removes all isolated tables, relationships, sub-diagrams, snapshots, and proposals in this Schema Project. Other projects are untouched."
              />
              {isLoading ? (
                <HStack gap={2} align="center">
                  <Spinner size="sm" />
                  <Text size="sm">Inspecting project contents...</Text>
                </HStack>
              ) : preview ? (
                <HStack gap={2} wrap="wrap">
                  <Badge label={`${preview.tableCount} tables`} variant="neutral" />
                  <Badge label={`${preview.relationshipCount} relationships`} variant="neutral" />
                  <Badge label={`${preview.domainCount} domains`} variant="neutral" />
                  <Badge label={`${preview.diagramCount} sub-diagrams`} variant="neutral" />
                  <Badge label={`${preview.snapshotCount} snapshots`} variant="neutral" />
                </HStack>
              ) : null}
              <TextInput
                label={`Type "${props.project.name}" to confirm`}
                value={confirmText}
                onChange={setConfirmText}
                placeholder={props.project.name}
              />
            </VStack>
          </LayoutContent>
        }
        footer={
          <LayoutFooter>
            <HStack gap={2} justify="end">
              <Button label="Cancel" variant="ghost" onClick={props.onClose} />
              <Button
                label={isDeleting ? "Deleting..." : "Delete Project"}
                variant="destructive"
                isDisabled={!matchesName || isDeleting}
                onClick={() => void handleDelete()}
              />
            </HStack>
          </LayoutFooter>
        }
      />
    </Dialog>
  );
}

export function BlastRadiusConfirmDialog(props: {
  isOpen: boolean;
  title: string;
  description: string;
  blastRadius: BlastRadiusSummary | null;
  isBusy?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <Dialog isOpen={props.isOpen} onOpenChange={(open) => !open && props.onCancel()} width={520} padding={5}>
      <Layout
        defaultHasDividers
        header={<DialogHeader title={props.title} onOpenChange={() => props.onCancel()} />}
        content={
          <LayoutContent>
            <VStack gap={3}>
              <Banner status="warning" title="Destructive schema change" description={props.description} />
              {props.blastRadius && (
                <VStack gap={2}>
                  <HStack gap={2} wrap="wrap">
                    <Badge label={`${props.blastRadius.affectedTables.length} affected tables`} variant="warning" />
                    <Badge
                      label={`${props.blastRadius.affectedRelationships.length} affected relationships`}
                      variant="warning"
                    />
                    <Badge label={`${props.blastRadius.affectedIndexes.length} affected indexes`} variant="neutral" />
                    <Badge
                      label={`${props.blastRadius.affectedSubDiagrams.length} affected sub-diagrams`}
                      variant="neutral"
                    />
                  </HStack>
                  {props.blastRadius.affectedRelationships.length > 0 && (
                    <Text size="sm" color="secondary">
                      Relationships impacted:{" "}
                      {props.blastRadius.affectedRelationships.map((r) => r.name).join(", ")}
                    </Text>
                  )}
                </VStack>
              )}
            </VStack>
          </LayoutContent>
        }
        footer={
          <LayoutFooter>
            <HStack gap={2} justify="end">
              <Button label="Cancel" variant="ghost" onClick={props.onCancel} />
              <Button
                label={props.isBusy ? "Applying..." : "Confirm & Apply"}
                variant="destructive"
                isDisabled={props.isBusy}
                onClick={props.onConfirm}
              />
            </HStack>
          </LayoutFooter>
        }
      />
    </Dialog>
  );
}

export function ErdImportDialog(props: {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  client: BrowserErdClient | null;
  projectId: string;
  revision: number;
  currentProjectSummary?: {
    tables: number;
    relationships: number;
    diagrams: number;
    domains: number;
  };
  onImported: () => void;
}) {
  const [format, setFormat] = useState<ErdImportFormat>("json");
  const [mode, setMode] = useState<"merge" | "replace">("merge");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [content, setContent] = useState("");
  const [preview, setPreview] = useState<ErdImportPreview | null>(null);
  const [archivePreview, setArchivePreview] = useState<ErdArchivePreview | null>(null);
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  useEffect(() => {
    if (props.isOpen) {
      setSelectedFile(null);
      setPreview(null);
      setArchivePreview(null);
      setConfirmReplace(false);
      setError(null);
    }
  }, [props.isOpen]);

  const runPreview = async (nextFormat: ErdImportFormat, nextMode: "merge" | "replace", text: string) => {
    if (!props.client || !text.trim()) return;
    setIsBusy(true);
    setError(null);
    setPreview(null);
    setArchivePreview(null);
    try {
      if (nextFormat === "json") {
        const res = await props.client.previewErdProjectImport({ content: text });
        setArchivePreview(res.preview);
      } else {
        const res = await props.client.previewErdImport(props.projectId, {
          format: nextFormat,
          mode: nextMode,
          content: text,
        });
        setPreview(res.preview);
      }
    } catch (e) {
      setError(formatError(e));
    } finally {
      setIsBusy(false);
    }
  };

  const handleFileChange = async (files: File | File[] | null) => {
    const file = Array.isArray(files) ? (files[0] ?? null) : files;
    setSelectedFile(file);
    setPreview(null);
    setArchivePreview(null);
    setConfirmReplace(false);
    setError(null);
    if (!file) return;

    const sizeErr = validateClientErdArchiveFile(file);
    if (sizeErr) {
      setError(sizeErr);
      return;
    }

    const text = await file.text();
    setContent(text);
    const detected = detectErdUploadFormat(file.name, text);
    const nextFormat: ErdImportFormat =
      detected === "sql" ? "sql" : detected === "dbml" ? "dbml" : "json";
    setFormat(nextFormat);
    await runPreview(nextFormat, mode, text);
  };

  const handleApply = async () => {
    if (!props.client || !content.trim()) return;
    if (mode === "replace" && !confirmReplace) return;
    setIsBusy(true);
    setError(null);
    try {
      if (format === "json") {
        await props.client.importErdArchiveIntoProject(props.projectId, {
          content,
          mode,
          expectedRevision: props.revision,
          confirmDestructive: mode === "replace" ? confirmReplace : false,
        });
      } else {
        await props.client.applyErdImport(props.projectId, {
          format,
          mode,
          content,
          expectedRevision: props.revision,
          confirm: mode === "replace" ? confirmReplace : false,
        });
      }
      props.onOpenChange(false);
      props.onImported();
    } catch (e) {
      setError(formatError(e));
    } finally {
      setIsBusy(false);
    }
  };

  const isPreviewValid =
    format === "json" ? Boolean(archivePreview?.valid) : Boolean(preview);
  const canApply =
    isPreviewValid && !isBusy && (mode !== "replace" || confirmReplace);

  return (
    <Dialog isOpen={props.isOpen} onOpenChange={props.onOpenChange} width={700} padding={5}>
      <Layout
        defaultHasDividers
        header={
          <DialogHeader
            title="Import ERD Archive or Schema (Project Archive / DBML / SQL DDL)"
            onOpenChange={props.onOpenChange}
          />
        }
        content={
          <LayoutContent>
            <VStack gap={3} width="100%">
              {error && <Banner status="error" title="Import error" description={error} />}
              <FileInput
                label="Upload Project Archive or Schema File"
                description="Drop an .erdproj.json whole-project backup, legacy .schema.json, .dbml, or .sql file (max 20 MB)."
                mode="dropzone"
                accept=".erdproj.json,.json,.dbml,.sql,.txt"
                maxSize={MAX_ERD_ARCHIVE_BYTES}
                width="100%"
                value={selectedFile}
                isLoading={isBusy}
                placeholder="Drop an .erdproj.json, .schema.json, .dbml, or .sql file here"
                onChange={(files) => void handleFileChange(files)}
              />

              <HStack gap={3} align="center" wrap="wrap">
                <SegmentedControl
                  label="Import format"
                  value={format}
                  onChange={(v) => {
                    setFormat(v as ErdImportFormat);
                    setPreview(null);
                    setArchivePreview(null);
                    setConfirmReplace(false);
                  }}
                >
                  <SegmentedControlItem value="json" label="Project Archive / JSON" />
                  <SegmentedControlItem value="dbml" label="DBML" />
                  <SegmentedControlItem value="sql" label="SQL DDL" />
                </SegmentedControl>
                <SegmentedControl
                  label="Import mode"
                  value={mode}
                  onChange={(v) => {
                    setMode(v as "merge" | "replace");
                    setConfirmReplace(false);
                  }}
                >
                  <SegmentedControlItem value="merge" label="Non-Destructive Merge" />
                  <SegmentedControlItem value="replace" label="Replace Entire Project" />
                </SegmentedControl>
              </HStack>

              {format !== "json" && (
                <TextArea
                  label="Schema Definition Text"
                  placeholder="Paste DBML or CREATE TABLE SQL DDL..."
                  value={content}
                  onChange={(v) => {
                    setContent(v);
                    setPreview(null);
                  }}
                  rows={8}
                />
              )}

              {format === "json" && !selectedFile && (
                <TextArea
                  label="Or Paste Project Archive JSON"
                  placeholder="Paste exported .erdproj.json or legacy .schema.json content..."
                  value={content}
                  onChange={(v) => {
                    setContent(v);
                    setArchivePreview(null);
                  }}
                  rows={5}
                />
              )}

              {archivePreview && (
                <VStack gap={3} width="100%">
                  <Divider />
                  {archivePreview.errors.length > 0 && (
                    <Banner
                      status="error"
                      title={`Archive validation failed (${archivePreview.errors.length} error${archivePreview.errors.length === 1 ? "" : "s"})`}
                      description={archivePreview.errors
                        .slice(0, 5)
                        .map((e) => `${e.path ? `[${e.path}] ` : ""}${e.message}`)
                        .join(" · ")}
                    />
                  )}
                  {archivePreview.isLegacyFormat && archivePreview.valid && (
                    <Banner
                      status="info"
                      title="Legacy schema-only backup detected"
                      description="Missing sub-diagrams will be synthesized with a default Overview diagram."
                    />
                  )}
                  {archivePreview.warnings.length > 0 && (
                    <Banner
                      status="warning"
                      title={`${archivePreview.warnings.length} compatibility notice${archivePreview.warnings.length === 1 ? "" : "s"}`}
                      description={archivePreview.warnings.slice(0, 4).join(" · ")}
                    />
                  )}
                  {archivePreview.valid && (
                    <>
                      {props.currentProjectSummary && (
                        <Card variant="muted" padding={3}>
                          <HStack justify="between" align="center" wrap="wrap" gap={2}>
                            <Text size="sm" weight="medium">
                              Current Project vs. Incoming Archive
                            </Text>
                            <HStack gap={1.5} wrap="wrap">
                              <Token
                                label={`Tables: ${props.currentProjectSummary.tables} → ${archivePreview.inventory.tables}`}
                                size="sm"
                                color="blue"
                              />
                              <Token
                                label={`Relations: ${props.currentProjectSummary.relationships} → ${archivePreview.inventory.relationships}`}
                                size="sm"
                                color="teal"
                              />
                              <Token
                                label={`Views: ${props.currentProjectSummary.diagrams} → ${archivePreview.inventory.diagrams}`}
                                size="sm"
                                color="purple"
                              />
                            </HStack>
                          </HStack>
                        </Card>
                      )}
                      <MetadataList title="Incoming Archive Inventory" columns={2} label={{ position: "top" }}>
                        {buildErdArchiveInventorySummary(archivePreview.inventory).map((item) => (
                          <MetadataListItem key={item.label} label={item.label}>
                            <Text size="sm" hasTabularNumbers>
                              {item.value}
                            </Text>
                          </MetadataListItem>
                        ))}
                      </MetadataList>
                    </>
                  )}
                </VStack>
              )}

              {preview && (
                <VStack gap={2} width="100%">
                  <Banner
                    status={preview.warnings.length > 0 ? "warning" : "success"}
                    title={`Parsed ${preview.summary.tables} tables, ${preview.summary.columns} columns, ${preview.summary.relationships} relationships, ${preview.summary.enums} enums`}
                    description={
                      preview.autoSliceDomains
                        ? "Large schema detected: domain sub-diagrams will be auto-generated."
                        : "Ready to import into this Schema Project."
                    }
                  />
                  {preview.warnings.length > 0 && (
                    <Text size="sm" color="secondary">
                      Skipped/Warnings ({preview.warnings.length}): {preview.warnings.slice(0, 5).join(" · ")}
                    </Text>
                  )}
                </VStack>
              )}

              {mode === "replace" && isPreviewValid && (
                <VStack gap={2} width="100%">
                  <Banner
                    status="warning"
                    title="Replace Entire Project overwrites current working state"
                    description="An automatic 'Pre-import safety checkpoint' snapshot of your current schema will be saved first so you can revert at any time. Existing local AI conversations and prior snapshots remain intact."
                  />
                  <CheckboxInput
                    label="I understand this will replace the current schema and sub-diagrams in this project"
                    value={confirmReplace}
                    onChange={setConfirmReplace}
                  />
                </VStack>
              )}
            </VStack>
          </LayoutContent>
        }
        footer={
          <LayoutFooter>
            <HStack gap={2} justify="end">
              <Button label="Cancel" variant="ghost" isDisabled={isBusy} onClick={() => props.onOpenChange(false)} />
              <Button
                label={isBusy ? "Validating..." : "Preview Import"}
                variant="secondary"
                isDisabled={!content.trim() || isBusy}
                onClick={() => void runPreview(format, mode, content)}
              />
              <Button
                label={
                  isBusy
                    ? "Importing..."
                    : mode === "replace"
                      ? "Replace Entire Project"
                      : "Apply Merge"
                }
                variant={mode === "replace" ? "destructive" : "primary"}
                isLoading={isBusy}
                isDisabled={!canApply}
                onClick={() => void handleApply()}
              />
            </HStack>
          </LayoutFooter>
        }
      />
    </Dialog>
  );
}

export function ErdExportDialog(props: {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  client: BrowserErdClient | null;
  projectId: string;
  activeDiagramId: string | null;
  onExportSvg?: () => void;
  onExportPng?: () => void | Promise<void>;
}) {
  const [format, setFormat] = useState<ErdExportFormat>("sql");
  const [scope, setScope] = useState<"project" | "diagram">("project");
  const [output, setOutput] = useState<{ filename: string; mimeType: string; content: string } | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isExportingArchive, setIsExportingArchive] = useState(false);
  const [isExportingPng, setIsExportingPng] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!props.isOpen || !props.client) return;
    let cancelled = false;
    setIsLoading(true);
    setError(null);
    props.client
      .exportErdSchema(props.projectId, {
        format,
        ...(scope === "diagram" && props.activeDiagramId ? { diagramId: props.activeDiagramId } : {}),
      })
      .then((res) => {
        if (!cancelled) setOutput({ filename: res.filename, mimeType: res.mimeType, content: res.content });
      })
      .catch((e) => {
        if (!cancelled) setError(formatError(e));
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [props.isOpen, props.client, props.projectId, format, scope, props.activeDiagramId]);

  const triggerDownload = (filename: string, mimeType: string, text: string) => {
    const blob = new Blob([text], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const downloadFile = () => {
    if (!output) return;
    triggerDownload(output.filename, output.mimeType, output.content);
  };

  const handleDownloadEntireArchive = async () => {
    if (!props.client || isExportingArchive) return;
    setIsExportingArchive(true);
    setError(null);
    try {
      const res = await props.client.exportErdProjectArchive(props.projectId);
      triggerDownload(res.filename, res.mimeType, JSON.stringify(res.archive, null, 2));
    } catch (e) {
      setError(formatError(e));
    } finally {
      setIsExportingArchive(false);
    }
  };

  const handleExportPngClick = async () => {
    if (!props.onExportPng || isExportingPng) return;
    setError(null);
    setIsExportingPng(true);
    try {
      await props.onExportPng();
    } catch (e) {
      setError(formatError(e));
    } finally {
      setIsExportingPng(false);
    }
  };

  return (
    <Dialog isOpen={props.isOpen} onOpenChange={props.onOpenChange} width={740} padding={5}>
      <Layout
        defaultHasDividers
        header={<DialogHeader title="Export ERD Project & Schema" onOpenChange={props.onOpenChange} />}
        content={
          <LayoutContent>
            <VStack gap={4} width="100%">
              {error && <Banner status="error" title="Export failed" description={error} />}

              <Card variant="muted" padding={3}>
                <VStack gap={2}>
                  <HStack justify="between" align="center" gap={3} wrap="wrap">
                    <HStack gap={2} align="center">
                      <Icon icon={Archive} size="sm" color="accent" />
                      <VStack gap={0.5}>
                        <Text size="sm" weight="semibold">
                          Entire Project Backup (.erdproj.json)
                        </Text>
                        <Text type="supporting" size="xsm" color="secondary">
                          Lossless portable archive: canonical schema, all sub-diagrams & canvas layouts, frames, sticky
                          notes, version snapshots, and sanitized proposal history. Local AI chat sessions are excluded.
                        </Text>
                      </VStack>
                    </HStack>
                    <Button
                      label={isExportingArchive ? "Exporting..." : "Download Project Archive"}
                      size="sm"
                      variant="primary"
                      icon={<Icon icon={Download} size="sm" />}
                      isLoading={isExportingArchive}
                      isDisabled={!props.client || isExportingArchive}
                      onClick={() => void handleDownloadEntireArchive()}
                    />
                  </HStack>
                </VStack>
              </Card>

              <Divider />

              <VStack gap={3} width="100%">
                <Text size="sm" weight="semibold">
                  Single-Format Schema & Diagram Exports
                </Text>
                <HStack gap={3} align="center" wrap="wrap">
                  <SegmentedControl
                    label="Export format"
                    value={format}
                    onChange={(v) => setFormat(v as ErdExportFormat)}
                  >
                    <SegmentedControlItem value="sql" label="SQL DDL" />
                    <SegmentedControlItem value="dbml" label="DBML" />
                    <SegmentedControlItem value="drawio" label=".drawio XML" />
                    <SegmentedControlItem value="markdown" label="Markdown" />
                    <SegmentedControlItem value="json" label="Schema JSON" />
                  </SegmentedControl>
                  <SegmentedControl
                    label="Export scope"
                    value={scope}
                    onChange={(v) => setScope(v as "project" | "diagram")}
                  >
                    <SegmentedControlItem value="project" label="Full Project" />
                    <SegmentedControlItem
                      value="diagram"
                      label="Active Sub-Diagram"
                      isDisabled={!props.activeDiagramId}
                    />
                  </SegmentedControl>
                </HStack>
                {(props.onExportSvg || props.onExportPng) && (
                  <HStack gap={2} align="center">
                    <Text size="sm" color="secondary">
                      Visual Canvas Image:
                    </Text>
                    {props.onExportSvg && (
                      <Button label="Download SVG" size="sm" variant="secondary" onClick={props.onExportSvg} />
                    )}
                    {props.onExportPng && (
                      <Button
                        label={isExportingPng ? "Exporting PNG…" : "Export PNG (High-Res)"}
                        size="sm"
                        variant="secondary"
                        isDisabled={isExportingPng}
                        onClick={() => void handleExportPngClick()}
                      />
                    )}
                  </HStack>
                )}
                {isLoading ? (
                  <HStack gap={2} align="center">
                    <Spinner size="sm" />
                    <Text size="sm">Generating export...</Text>
                  </HStack>
                ) : output ? (
                  <CodeBlock
                    width="100%"
                    maxHeight={320}
                    title={output.filename}
                    code={output.content.slice(0, 60_000)}
                    language={
                      format === "drawio"
                        ? "xml"
                        : format === "dbml"
                          ? dbmlLanguage
                          : format
                    }
                  />
                ) : null}
              </VStack>
            </VStack>
          </LayoutContent>
        }
        footer={
          <LayoutFooter>
            <HStack gap={2} justify="end">
              <Button label="Close" variant="ghost" onClick={() => props.onOpenChange(false)} />
              <Button
                label={output ? `Download ${output.filename}` : "Download"}
                variant="secondary"
                isDisabled={!output || isLoading}
                onClick={downloadFile}
              />
            </HStack>
          </LayoutFooter>
        }
      />
    </Dialog>
  );
}
