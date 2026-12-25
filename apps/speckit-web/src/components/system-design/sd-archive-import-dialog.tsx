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
  MAX_SD_ARCHIVE_BYTES,
  SD_ARCHIVE_FORMAT,
  SYSTEM_PROFILES,
  type BrowserSystemDesignClient,
  type SdArchiveImportPreview,
  type SdArchiveInventory,
  type SystemProfile,
} from "@speckit-studio/client/browser";
import { AlertCircle, AlertTriangle, CheckCircle2, Info, Upload } from "lucide-react";
import { useState } from "react";
import { formatError } from "../../api";

const PROFILE_LABELS = new Map<SystemProfile, string>(SYSTEM_PROFILES.map((p) => [p.id, p.label]));

export function formatArchiveBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function validateClientArchiveFile(file: { name: string; size: number }): string | null {
  if (file.size <= 0) return "Selected file is empty.";
  if (file.size > MAX_SD_ARCHIVE_BYTES) {
    const maxMb = Math.round(MAX_SD_ARCHIVE_BYTES / (1024 * 1024));
    return `File "${file.name}" (${formatArchiveBytes(file.size)}) exceeds the maximum supported archive size of ${maxMb} MB.`;
  }
  return null;
}

export function detectUploadFormat(filename: string, content: string): "archive" | "sdsl" | "mermaid" {
  const lower = filename.toLowerCase();
  if (lower.endsWith(".sdproj.json") || lower.endsWith(".json")) return "archive";
  if (lower.endsWith(".mmd") || lower.endsWith(".mermaid")) return "mermaid";
  if (lower.endsWith(".sdsl")) return "sdsl";

  const trimmed = content.trim();
  if (trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      if (
        parsed.format === SD_ARCHIVE_FORMAT ||
        Array.isArray(parsed.elements) ||
        Array.isArray(parsed.views) ||
        parsed.schemaVersion === 2
      ) {
        return "archive";
      }
    } catch {
      // fall through to text heuristics
    }
  }
  if (/^(C4Context|C4Container|C4Component|C4Deployment|flowchart|graph|sequenceDiagram)\b/m.test(trimmed)) {
    return "mermaid";
  }
  return "sdsl";
}

export function buildArchiveInventorySummary(
  inventory: SdArchiveInventory,
): Array<{ label: string; value: string }> {
  return [
    { label: "Elements", value: inventory.elements.toLocaleString() },
    { label: "Relationships", value: inventory.relationships.toLocaleString() },
    {
      label: "Views & Layouts",
      value: `${inventory.views} (${inventory.viewNodes} nodes · ${inventory.viewFrames} frames · ${inventory.viewNotes} notes)`,
    },
    { label: "Deployment", value: `${inventory.deploymentNodes} nodes · ${inventory.deploymentPlacements} placements` },
    { label: "Runtime Flows", value: `${inventory.runtimeFlows} (${inventory.runtimeFlowSteps} steps)` },
    {
      label: "Governance",
      value: `${inventory.nfrs} NFRs · ${inventory.capacityEstimates} sizing · ${inventory.adrs} ADRs · ${inventory.diagnosticWaivers} waivers`,
    },
    { label: "Version Snapshots", value: inventory.snapshots.toLocaleString() },
    { label: "Proposal History", value: inventory.proposals.toLocaleString() },
  ];
}

export interface ImportProjectArchiveDialogProps {
  isOpen: boolean;
  client: BrowserSystemDesignClient | null;
  onOpenChange: (open: boolean) => void;
  onImported: (projectId: string) => void;
}

export function ImportProjectArchiveDialog({
  isOpen,
  client,
  onOpenChange,
  onImported,
}: ImportProjectArchiveDialogProps) {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [rawContent, setRawContent] = useState<string>("");
  const [preview, setPreview] = useState<SdArchiveImportPreview | null>(null);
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

    const sizeError = validateClientArchiveFile(file);
    if (sizeError) {
      setError(sizeError);
      return;
    }

    setIsPreviewing(true);
    try {
      const text = await file.text();
      setRawContent(text);
      const res = await client.previewSystemDesignProjectImport({ content: text });
      setPreview(res.preview);
      setTargetName(res.preview.project.suggestedName || res.preview.project.name || "");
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
      const res = await client.importSystemDesignProject({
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

  const summaryItems = preview ? buildArchiveInventorySummary(preview.inventory) : [];
  const formatLabel =
    preview?.detectedFormat === "project_archive_v1"
      ? `Portable Project Archive v${preview.archiveVersion}`
      : preview?.detectedFormat === "legacy_json_v2"
        ? "Legacy System Design JSON (v2)"
        : "Legacy System Design JSON (v1)";

  return (
    <Dialog isOpen={isOpen} onOpenChange={handleOpenChange} width={640} padding={5}>
      <Layout
        defaultHasDividers
        header={<DialogHeader title="Import System Design Project" onOpenChange={handleOpenChange} />}
        content={
          <LayoutContent>
            <VStack gap={3} width="100%">
              {error && <Banner status="error" title="Could not read or import project archive" description={error} />}

              <FileInput
                label="Portable Project Archive (.sdproj.json or legacy .json)"
                description="Drop an exported System Design project file here or browse to select one. Maximum size: 20 MB."
                mode="dropzone"
                accept=".sdproj.json,.json,application/json"
                maxSize={MAX_SD_ARCHIVE_BYTES}
                width="100%"
                value={selectedFile}
                isLoading={isPreviewing}
                isDisabled={isImporting}
                placeholder="Drop a .sdproj.json project archive here, or choose a file"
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
                      description={preview.errors.map((e) => `${e.path ? `[${e.path}] ` : ""}${e.message}`).join(" · ")}
                    />
                  )}

                  {preview.compatibilityNotices.map((notice, idx) => (
                    <Banner key={idx} status="info" title="Legacy format compatibility" description={notice} />
                  ))}

                  {preview.warnings.length > 0 && (
                    <Banner
                      status="warning"
                      title={`${preview.warnings.length} compatibility warning${preview.warnings.length === 1 ? "" : "s"}`}
                      description={preview.warnings
                        .slice(0, 4)
                        .map((w) => w.message)
                        .join(" · ")}
                    />
                  )}

                  {preview.valid && (
                    <>
                      <HStack gap={1.5} align="center" wrap="wrap">
                        <Icon icon={CheckCircle2} size="sm" color="green" />
                        <Text type="body" weight="semibold">
                          {preview.project.name}
                        </Text>
                        <Token label={formatLabel} size="sm" color="teal" />
                        <Token label={`source rev ${preview.project.sourceRevision}`} size="sm" color="default" />
                      </HStack>

                      {preview.project.description && (
                        <Text type="supporting" size="sm" color="secondary">
                          {preview.project.description}
                        </Text>
                      )}

                      {preview.project.profiles.length > 0 && (
                        <HStack gap={1.5} wrap="wrap">
                          {preview.project.profiles.map((p) => (
                            <Token key={p} label={PROFILE_LABELS.get(p) ?? p} size="sm" color="blue" />
                          ))}
                        </HStack>
                      )}

                      <TextInput
                        label="New Project Name"
                        width="100%"
                        value={targetName}
                        isDisabled={isImporting}
                        description={
                          preview.project.hasNameCollision
                            ? "A project with the original name already exists; a non-colliding name has been suggested."
                            : "Customize the display name for the newly imported isolated project."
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
                          preview.exclusions.excludedConversationCount > 0
                            ? `${preview.exclusions.excludedConversationCount} local AI conversation(s) from the source workspace were omitted. ${preview.exclusions.reason}`
                            : preview.exclusions.reason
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
                    Imports create a brand-new isolated project with all views, canvas layouts, governance records, and version snapshots intact.
                  </Text>
                </HStack>
              )}
            </VStack>
          </LayoutContent>
        }
        footer={
          <LayoutFooter>
            <HStack justify="end" gap={2}>
              <Button label="Cancel" variant="ghost" isDisabled={isImporting} onClick={() => handleOpenChange(false)} />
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
