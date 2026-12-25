import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { Divider } from "@astryxdesign/core/Divider";
import { FileInput } from "@astryxdesign/core/FileInput";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { Layout, LayoutContent, LayoutFooter } from "@astryxdesign/core/Layout";
import { MetadataList, MetadataListItem } from "@astryxdesign/core/MetadataList";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Token } from "@astryxdesign/core/Token";
import { VStack } from "@astryxdesign/core/VStack";
import {
  ERD_ARCHIVE_FORMAT,
  MAX_ERD_ARCHIVE_BYTES,
  type BrowserErdClient,
  type ErdArchiveInventory,
  type ErdArchivePreview,
} from "@speckit-studio/client/browser";
import { AlertCircle, AlertTriangle, CheckCircle2, Info, Upload } from "lucide-react";
import { useState } from "react";
import { formatError } from "../../api";

export function formatErdArchiveBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function validateClientErdArchiveFile(file: { name: string; size: number }): string | null {
  if (file.size <= 0) return "Selected file is empty.";
  if (file.size > MAX_ERD_ARCHIVE_BYTES) {
    const maxMb = Math.round(MAX_ERD_ARCHIVE_BYTES / (1024 * 1024));
    return `File "${file.name}" (${formatErdArchiveBytes(file.size)}) exceeds the maximum supported archive size of ${maxMb} MB.`;
  }
  return null;
}

export function detectErdUploadFormat(
  filename: string,
  content: string,
): "archive" | "legacy-json" | "sql" | "dbml" {
  const lower = filename.toLowerCase();
  if (lower.endsWith(".erdproj.json")) return "archive";
  if (lower.endsWith(".sql")) return "sql";
  if (lower.endsWith(".dbml")) return "dbml";

  const trimmed = content.trim();
  if (trimmed.startsWith("{") || lower.endsWith(".json")) {
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      if (parsed && typeof parsed === "object") {
        if (parsed.format === ERD_ARCHIVE_FORMAT) return "archive";
        if (Array.isArray(parsed.tables)) return "legacy-json";
        if (typeof parsed.format === "string") return "archive";
      }
    } catch {
      if (lower.endsWith(".json")) return "archive";
    }
  }

  if (/\bCREATE\s+(TABLE|TYPE|INDEX)\b/i.test(trimmed)) return "sql";
  return "dbml";
}

export function buildErdArchiveInventorySummary(
  inventory: ErdArchiveInventory,
): Array<{ label: string; value: string }> {
  return [
    {
      label: "Tables & Columns",
      value: `${inventory.tables.toLocaleString()} tables · ${inventory.columns.toLocaleString()} columns`,
    },
    { label: "Relationships", value: inventory.relationships.toLocaleString() },
    {
      label: "Organization",
      value: `${inventory.namespaces} namespaces · ${inventory.domains} domains · ${inventory.enums} enums`,
    },
    {
      label: "Indexes & Constraints",
      value: `${inventory.indexes} indexes · ${inventory.constraints} constraints`,
    },
    {
      label: "Sub-Diagrams & Layouts",
      value: `${inventory.diagrams} (${inventory.diagramNodes} cards · ${inventory.domainFrames} frames · ${inventory.notes} notes)`,
    },
    {
      label: "History",
      value: `${inventory.snapshots} snapshots · ${inventory.proposals} proposals`,
    },
  ];
}

export interface ErdImportProjectArchiveDialogProps {
  isOpen: boolean;
  client: BrowserErdClient | null;
  onOpenChange: (open: boolean) => void;
  onImported: (projectId: string) => void;
}

export function ErdImportProjectArchiveDialog({
  isOpen,
  client,
  onOpenChange,
  onImported,
}: ErdImportProjectArchiveDialogProps) {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [rawContent, setRawContent] = useState("");
  const [preview, setPreview] = useState<ErdArchivePreview | null>(null);
  const [targetName, setTargetName] = useState("");
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const resetState = () => {
    setSelectedFile(null);
    setRawContent("");
    setPreview(null);
    setTargetName("");
    setError(null);
    setIsPreviewing(false);
    setIsImporting(false);
  };

  const handleOpenChange = (open: boolean) => {
    if (!open) resetState();
    onOpenChange(open);
  };

  const handleFileChange = async (files: File | File[] | null) => {
    const file = Array.isArray(files) ? (files[0] ?? null) : files;
    setSelectedFile(file);
    setPreview(null);
    setError(null);
    setRawContent("");
    setTargetName("");

    if (!file || !client) return;

    const sizeError = validateClientErdArchiveFile(file);
    if (sizeError) {
      setError(sizeError);
      return;
    }

    setIsPreviewing(true);
    try {
      const text = await file.text();
      setRawContent(text);
      const res = await client.previewErdProjectImport({ content: text });
      setPreview(res.preview);
      setTargetName(res.preview.suggestedProjectName || res.preview.sourceProject.name || "");
    } catch (err) {
      setError(formatError(err));
    } finally {
      setIsPreviewing(false);
    }
  };

  const handleConfirmImport = async () => {
    if (!client || !rawContent || !preview?.valid) return;
    setIsImporting(true);
    setError(null);
    try {
      const res = await client.importErdProject({
        content: rawContent,
        name: targetName.trim() || undefined,
      });
      resetState();
      onOpenChange(false);
      onImported(res.project.id);
    } catch (err) {
      setError(formatError(err));
    } finally {
      setIsImporting(false);
    }
  };

  const summaryItems = preview ? buildErdArchiveInventorySummary(preview.inventory) : [];
  const formatLabel =
    preview?.detectedFormat === "erd-archive-v1"
      ? `Portable ERD Archive v${preview.archiveVersion}`
      : "Legacy ERD Schema JSON";
  const conversationExclusion = preview?.exclusions.find((e) => e.category === "conversations");

  return (
    <Dialog isOpen={isOpen} onOpenChange={handleOpenChange} width={640} padding={5}>
      <Layout
        defaultHasDividers
        header={<DialogHeader title="Import ERD Design Project" onOpenChange={handleOpenChange} />}
        content={
          <LayoutContent>
            <VStack gap={3} width="100%">
              {error && (
                <Banner
                  status="error"
                  title="Could not read or import ERD archive"
                  description={error}
                />
              )}

              <FileInput
                label="Portable ERD Project Archive (.erdproj.json or legacy .schema.json)"
                description="Drop an exported ERD Design project file here or browse to select one. Maximum size: 20 MB."
                mode="dropzone"
                accept=".erdproj.json,.json,application/json"
                maxSize={MAX_ERD_ARCHIVE_BYTES}
                width="100%"
                value={selectedFile}
                isLoading={isPreviewing}
                isDisabled={isImporting}
                placeholder="Drop an .erdproj.json project archive here, or choose a file"
                status={
                  error
                    ? { type: "error", message: error }
                    : preview?.valid
                      ? { type: "success", message: `Validated ${formatLabel}` }
                      : preview && !preview.valid
                        ? { type: "error", message: `${preview.errors.length} validation error(s) found` }
                        : undefined
                }
                onChange={(files) => void handleFileChange(files)}
              />

              {preview && (
                <VStack gap={3} width="100%">
                  <Divider />

                  {preview.errors.length > 0 && (
                    <Banner
                      status="error"
                      title={`Import blocked (${preview.errors.length} validation error${preview.errors.length === 1 ? "" : "s"})`}
                      description={preview.errors
                        .slice(0, 5)
                        .map((e) => `${e.path ? `[${e.path}] ` : ""}${e.message}`)
                        .join(" · ")}
                    />
                  )}

                  {preview.isLegacyFormat && preview.valid && (
                    <Banner
                      status="info"
                      title="Legacy schema-only backup detected"
                      description="This file was exported prior to whole-project archives. All schema entities will be restored and a default Overview sub-diagram will be generated."
                    />
                  )}

                  {preview.warnings.length > 0 && (
                    <Banner
                      status="warning"
                      title={`${preview.warnings.length} compatibility notice${preview.warnings.length === 1 ? "" : "s"}`}
                      description={preview.warnings.slice(0, 4).join(" · ")}
                    />
                  )}

                  {preview.valid && (
                    <>
                      <HStack gap={1.5} align="center" wrap="wrap">
                        <Icon icon={CheckCircle2} size="sm" color="green" />
                        <Text type="body" weight="semibold">
                          {preview.sourceProject.name}
                        </Text>
                        <Token label={formatLabel} size="sm" color="teal" />
                        <Token label={`source rev ${preview.sourceProject.revision}`} size="sm" color="default" />
                      </HStack>

                      {preview.sourceProject.description && (
                        <Text type="supporting" size="sm" color="secondary">
                          {preview.sourceProject.description}
                        </Text>
                      )}

                      <TextInput
                        label="New Project Name"
                        width="100%"
                        value={targetName}
                        isDisabled={isImporting}
                        description={
                          preview.hasNameCollision
                            ? "A project with the original name or identifier already exists; a non-colliding name has been suggested."
                            : "Customize the display name for the newly imported isolated ERD project."
                        }
                        onChange={setTargetName}
                      />

                      <MetadataList title="Archive Inventory" columns={2} label={{ position: "top" }}>
                        {summaryItems.map((item) => (
                          <MetadataListItem key={item.label} label={item.label}>
                            <Text size="sm" hasTabularNumbers>
                              {item.value}
                            </Text>
                          </MetadataListItem>
                        ))}
                      </MetadataList>

                      <Banner
                        status="info"
                        title="Local AI conversations start fresh"
                        description={
                          conversationExclusion?.reason ??
                          "Machine-local AI agent chat sessions and host workspace paths are omitted from portable archives."
                        }
                      />
                    </>
                  )}
                </VStack>
              )}

              {!preview && !error && !isPreviewing && (
                <HStack gap={2} align="center">
                  <Icon icon={Info} size="sm" color="secondary" />
                  <Text type="supporting" size="sm" color="secondary">
                    Imports create a brand-new isolated ERD project with all tables, relationships, sub-diagrams,
                    canvas layouts, domain frames, sticky notes, and version snapshots intact.
                  </Text>
                </HStack>
              )}
            </VStack>
          </LayoutContent>
        }
        footer={
          <LayoutFooter>
            <HStack justify="end" gap={2}>
              <Button
                label="Cancel"
                variant="ghost"
                isDisabled={isImporting}
                onClick={() => handleOpenChange(false)}
              />
              <Button
                label={isImporting ? "Importing Project…" : "Import as New Project"}
                variant="primary"
                isLoading={isImporting}
                isDisabled={!preview?.valid || !targetName.trim() || isPreviewing || isImporting}
                icon={
                  preview && !preview.valid ? (
                    <Icon icon={AlertCircle} size="sm" />
                  ) : preview?.warnings.length ? (
                    <Icon icon={AlertTriangle} size="sm" />
                  ) : (
                    <Icon icon={Upload} size="sm" />
                  )
                }
                onClick={() => void handleConfirmImport()}
              />
            </HStack>
          </LayoutFooter>
        }
      />
    </Dialog>
  );
}
