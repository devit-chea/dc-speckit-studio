import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Code } from "@astryxdesign/core/Code";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Layout, LayoutContent, LayoutFooter } from "@astryxdesign/core/Layout";
import { Table, type TableColumn } from "@astryxdesign/core/Table";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { VStack } from "@astryxdesign/core/VStack";
import { Pencil, RefreshCw, RotateCcw, SlidersHorizontal } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { formatSandboxError, type SandboxServiceClient } from "../../sandbox/sandbox-client";
import type { SandboxSettingRecord } from "../../sandbox/types";
import { PageFrame, PanelSection } from "../shell/page-frame";

interface SandboxSettingsViewProps {
  client: SandboxServiceClient;
  isAdmin: boolean;
}

function formatSettingValue(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "string") return value;
  return JSON.stringify(value);
}

export function SandboxSettingsView({ client, isAdmin }: SandboxSettingsViewProps) {
  const [settings, setSettings] = useState<SandboxSettingRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [editing, setEditing] = useState<SandboxSettingRecord | null>(null);
  const [draftValue, setDraftValue] = useState("");
  const [isSaving, setIsSaving] = useState(false);

  const load = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await client.listSettings();
      setSettings(res.settings);
    } catch (err) {
      setError(formatSandboxError(err));
    } finally {
      setIsLoading(false);
    }
  }, [client]);

  useEffect(() => {
    void load();
  }, [load]);

  const openEdit = (record: SandboxSettingRecord) => {
    setEditing(record);
    setDraftValue(record.value === null || record.value === undefined ? "" : String(record.value));
  };

  const saveEdit = async () => {
    if (!editing || !draftValue.trim()) return;
    setIsSaving(true);
    setError(null);
    setNotice(null);
    try {
      await client.updateSetting(editing.key, draftValue.trim());
      setNotice(`Updated setting "${editing.key}".`);
      setEditing(null);
      await load();
    } catch (err) {
      setError(formatSandboxError(err));
    } finally {
      setIsSaving(false);
    }
  };

  const resetSetting = async (key: string) => {
    setIsSaving(true);
    setError(null);
    setNotice(null);
    try {
      await client.updateSetting(key, null);
      setNotice(`Reset setting "${key}" to default.`);
      setEditing(null);
      await load();
    } catch (err) {
      setError(formatSandboxError(err));
    } finally {
      setIsSaving(false);
    }
  };

  const columns: TableColumn<SandboxSettingRecord>[] = [
    {
      key: "key",
      header: "Key",
      renderCell: (s) => (
        <VStack gap={0.5}>
          <Code>{s.key}</Code>
          {s.description && (
            <Text type="supporting" color="secondary" maxLines={2}>
              {s.description}
            </Text>
          )}
        </VStack>
      ),
    },
    {
      key: "value",
      header: "Value",
      renderCell: (s) => <Code color="secondary">{formatSettingValue(s.value)}</Code>,
    },
    {
      key: "source",
      header: "Source",
      renderCell: (s) => (
        <HStack gap={1} align="center">
          <Badge label={s.source || "default"} variant={s.source && s.source !== "default" ? "info" : "neutral"} />
          {s.restartRequired && <Badge label="Restart" variant="warning" />}
        </HStack>
      ),
    },
    {
      key: "actions",
      header: "Actions",
      align: "end",
      renderCell: (s) => (
        <HStack gap={1} justify="end">
          <IconButton
            label={`Edit ${s.key}`}
            tooltip={isAdmin ? "Edit setting" : "Admin token required"}
            size="sm"
            variant="ghost"
            icon={<Icon icon={Pencil} size="xsm" />}
            isDisabled={!isAdmin || isSaving}
            onClick={() => openEdit(s)}
          />
          <IconButton
            label={`Reset ${s.key}`}
            tooltip={isAdmin ? "Reset to default" : "Admin token required"}
            size="sm"
            variant="ghost"
            icon={<Icon icon={RotateCcw} size="xsm" />}
            isDisabled={!isAdmin || isSaving}
            onClick={() => void resetSetting(s.key)}
          />
        </HStack>
      ),
    },
  ];

  return (
    <>
      <PageFrame
        title="Sandbox Settings"
        description="Inspect and override global Docker Sandbox (sbx) runtime settings."
        titleAccessory={!isAdmin ? <Badge label="Admin required to edit" variant="warning" /> : undefined}
        actions={
          <Button
            label="Refresh"
            size="sm"
            variant="secondary"
            icon={<Icon icon={RefreshCw} size="xsm" />}
            isDisabled={isLoading}
            onClick={() => void load()}
          />
        }
        notices={
          (error || notice || !isAdmin) && (
            <VStack gap={2}>
              {!isAdmin && (
                <Banner
                  status="info"
                  title="Read-only settings view"
                  description="Modifying or resetting sbx settings requires an admin bearer token."
                />
              )}
              {error && (
                <Banner status="error" title="Settings error" description={error} isDismissable onDismiss={() => setError(null)} />
              )}
              {notice && <Banner status="success" title={notice} isDismissable onDismiss={() => setNotice(null)} />}
            </VStack>
          )
        }
      >
        <PanelSection
          title={`Runtime settings (${settings.length})`}
          description="Overrides apply to the local sbx daemon. Settings marked Restart take effect after restarting sandboxes."
        >
          <Table
            data={settings}
            columns={columns}
            idKey="key"
            hasHover
            emptyState={
              <EmptyState
                title={isLoading ? "Loading settings…" : "No settings returned"}
                description={
                  isLoading
                    ? "Fetching sbx settings from speckit-sandbox."
                    : "Ensure sbx is installed and speckit-sandbox is running."
                }
                icon={<Icon icon={SlidersHorizontal} size="lg" />}
              />
            }
          />
        </PanelSection>
      </PageFrame>

      <Dialog
        isOpen={Boolean(editing)}
        onOpenChange={(open) => {
          if (!open) setEditing(null);
        }}
        width={480}
        padding={5}
        purpose="form"
      >
        <Layout
          defaultHasDividers
          header={
            <DialogHeader
              title={`Edit ${editing?.key ?? "setting"}`}
              subtitle={editing?.description || "Override this sbx setting or reset it to the default value."}
              onOpenChange={(open) => {
                if (!open) setEditing(null);
              }}
            />
          }
          content={
            <LayoutContent>
              <TextInput
                label="Value"
                value={draftValue}
                onChange={setDraftValue}
                description={editing?.type ? `Expected type: ${editing.type}` : undefined}
                isRequired
                isDisabled={isSaving}
                onEnter={() => void saveEdit()}
              />
            </LayoutContent>
          }
          footer={
            <LayoutFooter>
              <HStack gap={2} justify="between">
                <Button
                  label="Reset to default"
                  variant="secondary"
                  icon={<Icon icon={RotateCcw} size="xsm" />}
                  isDisabled={isSaving || !editing}
                  onClick={() => editing && void resetSetting(editing.key)}
                />
                <HStack gap={2}>
                  <Button label="Cancel" variant="ghost" isDisabled={isSaving} onClick={() => setEditing(null)} />
                  <Button
                    label={isSaving ? "Saving…" : "Save"}
                    variant="primary"
                    isDisabled={isSaving || !draftValue.trim()}
                    onClick={() => void saveEdit()}
                  />
                </HStack>
              </HStack>
            </LayoutFooter>
          }
        />
      </Dialog>
    </>
  );
}
