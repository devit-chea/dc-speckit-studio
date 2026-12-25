import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { HStack } from "@astryxdesign/core/HStack";
import { Layout, LayoutContent, LayoutFooter } from "@astryxdesign/core/Layout";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { VStack } from "@astryxdesign/core/VStack";
import { useState } from "react";
import { GatewayError, type AcpGatewayClient } from "../../acp/gateway-client";
import type { SandboxExportSummary } from "../../acp/types";

interface ExportBranchDialogProps {
  gateway: AcpGatewayClient;
  sessionId: string;
  defaultBranch: string;
  onClose: () => void;
  onExported: (exported: SandboxExportSummary) => void;
}

/** Exports an isolated-copy session's changes into a new local git branch (FR-017, T070). */
export function ExportBranchDialog({
  gateway,
  sessionId,
  defaultBranch,
  onClose,
  onExported,
}: ExportBranchDialogProps) {
  const [branch, setBranch] = useState(defaultBranch);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [exported, setExported] = useState<SandboxExportSummary | null>(null);

  const runExport = async () => {
    const trimmed = branch.trim();
    if (!trimmed) {
      setFieldError("Enter a branch name");
      return;
    }
    setFieldError(null);
    setSubmitError(null);
    setIsExporting(true);
    try {
      const res = await gateway.exportBranch(sessionId, trimmed);
      setExported(res.export);
      onExported(res.export);
    } catch (err) {
      if (err instanceof GatewayError && (err.code === "invalid_branch_name" || err.code === "branch_exists")) {
        setFieldError(
          err.code === "branch_exists"
            ? `Branch "${trimmed}" already exists — choose another name`
            : err.message,
        );
      } else {
        setSubmitError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <Dialog isOpen onOpenChange={(isOpen) => !isOpen && onClose()} purpose="form" padding={4}>
      <Layout
        defaultHasDividers
        header={<DialogHeader title="Export isolated changes to branch" onOpenChange={() => onClose()} />}
        content={
          <LayoutContent>
            <VStack gap={4}>
              <Text color="secondary">
                Creates a new local git branch from this sandbox without merging or switching your checked-out branch.
              </Text>
              <TextInput
                label="Branch name"
                value={branch}
                onChange={(v) => {
                  setBranch(v);
                  if (fieldError) setFieldError(null);
                }}
                onEnter={() => void runExport()}
                hasAutoFocus
                isDisabled={isExporting}
                status={fieldError ? { type: "error", message: fieldError } : undefined}
              />
              {submitError && <Banner status="error" title="Export failed" description={submitError} />}
              {exported && (
                <Banner
                  status="success"
                  title={`Exported branch ${exported.branch}`}
                  description={`Commit ${exported.commit.slice(0, 12)} is ready in your local repository.`}
                />
              )}
            </VStack>
          </LayoutContent>
        }
        footer={
          <LayoutFooter>
            <HStack gap={2} justify="end">
              <Button label={exported ? "Done" : "Cancel"} variant="secondary" onClick={onClose} />
              {!exported && (
                <Button
                  label={isExporting ? "Exporting…" : "Export branch"}
                  variant="primary"
                  isDisabled={isExporting}
                  onClick={() => void runExport()}
                />
              )}
            </HStack>
          </LayoutFooter>
        }
      />
    </Dialog>
  );
}
