import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Layout, LayoutContent, LayoutFooter } from "@astryxdesign/core/Layout";
import { Table, type TableColumn } from "@astryxdesign/core/Table";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import type { ProjectInfo } from "@speckit-studio/client/browser";
import { Box, Eye, Plus, RefreshCw, Square, Trash2, Wrench } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { formatSandboxError, type SandboxServiceClient } from "../../sandbox/sandbox-client";
import type { SandboxHarnessInfo, SandboxInfo, SandboxRuntimeStatus } from "../../sandbox/types";
import { HarnessLogo, resolveHarnessBrand } from "../agent/harness-logo";
import { PageFrame, PanelSection } from "../shell/page-frame";
import { CreateSandboxDialog } from "./create-sandbox-dialog";
import { PruneSandboxDialog } from "./prune-sandbox-dialog";
import { RuntimeStatusBar } from "./runtime-status-bar";
import { SandboxInspector } from "./sandbox-inspector";

interface SandboxesViewProps {
  client: SandboxServiceClient;
  projects: ProjectInfo[];
  runtime: SandboxRuntimeStatus | null;
  runtimeError: string | null;
  isRuntimeLoading: boolean;
  isReadonly: boolean;
  isAdmin: boolean;
  onRefreshRuntime: () => void;
}

export function SandboxesView({
  client,
  projects,
  runtime,
  runtimeError,
  isRuntimeLoading,
  isReadonly,
  isAdmin,
  onRefreshRuntime,
}: SandboxesViewProps) {
  const [sandboxes, setSandboxes] = useState<SandboxInfo[]>([]);
  const [harnesses, setHarnesses] = useState<SandboxHarnessInfo[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [busyName, setBusyName] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [selectedName, setSelectedName] = useState<string | null>(null);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isPruneOpen, setIsPruneOpen] = useState(false);
  const [removingName, setRemovingName] = useState<string | null>(null);
  const [hasUnexportedWarning, setHasUnexportedWarning] = useState(false);

  const startRemove = (name: string) => {
    setRemovingName(name);
    setHasUnexportedWarning(false);
    const sb = sandboxes.find((s) => s.name === name);
    const cwd = sb?.workspaces[0];
    if (cwd) {
      void client
        .checkUnexportedChanges(name, cwd)
        .then((res) => setHasUnexportedWarning(res.hasUnexportedChanges))
        .catch(() => setHasUnexportedWarning(false));
    }
  };

  const loadSandboxes = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const [listRes, harnessesRes] = await Promise.all([
        client.listSandboxes(),
        client.listHarnesses().catch(() => ({ harnesses: [] })),
      ]);
      setSandboxes(listRes.sandboxes);
      setHarnesses(harnessesRes.harnesses);
      setSelectedName((prev) => (prev && listRes.sandboxes.some((s) => s.name === prev) ? prev : null));
    } catch (err) {
      setError(formatSandboxError(err));
    } finally {
      setIsLoading(false);
    }
  }, [client]);

  useEffect(() => {
    void loadSandboxes();
  }, [loadSandboxes]);

  const stopSandbox = async (name: string) => {
    setBusyName(name);
    setError(null);
    setNotice(null);
    try {
      await client.stopSandbox(name);
      setNotice(`Stopped sandbox "${name}".`);
      await loadSandboxes();
    } catch (err) {
      setError(formatSandboxError(err));
    } finally {
      setBusyName(null);
    }
  };

  const confirmRemove = async () => {
    if (!removingName) return;
    const name = removingName;
    setBusyName(name);
    setError(null);
    setNotice(null);
    try {
      await client.removeSandbox(name);
      setRemovingName(null);
      if (selectedName === name) setSelectedName(null);
      setNotice(`Removed sandbox "${name}".`);
      await loadSandboxes();
    } catch (err) {
      setError(formatSandboxError(err));
    } finally {
      setBusyName(null);
    }
  };

  const selectedSandbox = sandboxes.find((s) => s.name === selectedName) ?? null;

  const columns: TableColumn<SandboxInfo>[] = [
    {
      key: "name",
      header: "Name",
      renderCell: (sb) => (
        <Button
          label={sb.name}
          variant="ghost"
          size="sm"
          onClick={() => setSelectedName(sb.name)}
        />
      ),
    },
    {
      key: "status",
      header: "Status",
      renderCell: (sb) => (
        <Badge
          label={sb.status}
          variant={sb.status.toLowerCase() === "running" ? "success" : "neutral"}
        />
      ),
    },
    {
      key: "agent",
      header: "Kit / Agent",
      renderCell: (sb) => {
        const brand = resolveHarnessBrand(sb.agent);
        if (!sb.agent) return <Text size="sm">—</Text>;
        if (!brand) return <Text size="sm">{sb.agent}</Text>;
        return (
          <HStack gap={1.5} align="center">
            <HarnessLogo harness={brand} size="xsm" />
            <Text size="sm">{sb.agent}</Text>
          </HStack>
        );
      },
    },
    {
      key: "workspaces",
      header: "Workspaces",
      renderCell: (sb) => (
        <Text size="sm" color="secondary" maxLines={1}>
          {sb.workspaces.length > 0 ? sb.workspaces.join(", ") : "—"}
        </Text>
      ),
    },
    {
      key: "createdAt",
      header: "Created",
      renderCell: (sb) => <Text size="sm" color="secondary">{sb.createdAt || "—"}</Text>,
    },
    {
      key: "actions",
      header: "Actions",
      align: "end",
      renderCell: (sb) => {
        const isRunning = sb.status.toLowerCase() === "running";
        const isBusy = busyName === sb.name;
        return (
          <HStack gap={1} justify="end">
            <IconButton
              label={`Inspect ${sb.name}`}
              tooltip="Inspect, exec & ports"
              size="sm"
              variant="ghost"
              icon={<Icon icon={Eye} size="xsm" />}
              onClick={() => setSelectedName(sb.name)}
            />
            <IconButton
              label={`Stop ${sb.name}`}
              tooltip="Stop sandbox"
              size="sm"
              variant="ghost"
              icon={<Icon icon={Square} size="xsm" />}
              isDisabled={isReadonly || !isRunning || isBusy}
              onClick={() => void stopSandbox(sb.name)}
            />
            <IconButton
              label={`Remove ${sb.name}`}
              tooltip="Remove sandbox"
              size="sm"
              variant="ghost"
              icon={<Icon icon={Trash2} size="xsm" />}
              isDisabled={isReadonly || isBusy}
              onClick={() => startRemove(sb.name)}
            />
          </HStack>
        );
      },
    },
  ];

  const runningCount = sandboxes.filter((s) => s.status.toLowerCase() === "running").length;

  return (
    <>
      <PageFrame
        title="Sandboxes"
        description="Create, inspect, execute commands in, and manage Docker microVM sandboxes."
        titleAccessory={
          <HStack gap={2} align="center">
            <Badge label={`${runningCount} running`} variant={runningCount > 0 ? "success" : "neutral"} />
            {isReadonly && <Badge label="Read-only" variant="warning" />}
          </HStack>
        }
        actions={
          <>
            <Button
              label="Refresh"
              size="sm"
              variant="secondary"
              icon={<Icon icon={RefreshCw} size="xsm" />}
              isDisabled={isLoading}
              onClick={() => {
                onRefreshRuntime();
                void loadSandboxes();
              }}
            />
            <Button
              label="Prune"
              size="sm"
              variant="secondary"
              icon={<Icon icon={Wrench} size="xsm" />}
              isDisabled={!isAdmin}
              onClick={() => setIsPruneOpen(true)}
            />
            <Button
              label="Create sandbox"
              size="sm"
              variant="primary"
              icon={<Icon icon={Plus} size="xsm" />}
              isDisabled={isReadonly}
              onClick={() => setIsCreateOpen(true)}
            />
          </>
        }
        inspector={
          selectedSandbox ? (
            <SandboxInspector
              client={client}
              sandbox={selectedSandbox}
              isReadonly={isReadonly}
              onStop={(name) => void stopSandbox(name)}
              onRemoveStart={(name) => startRemove(name)}
              onClose={() => setSelectedName(null)}
            />
          ) : undefined
        }
        inspectorLabel={selectedSandbox ? `Sandbox ${selectedSandbox.name}` : "Sandbox inspector"}
        inspectorAutoSaveId="sandboxes-inspector"
        inspectorAutoOpenKey={selectedName}
        notices={
          (error || notice) && (
            <VStack gap={2}>
              {error && (
                <Banner status="error" title="Sandbox error" description={error} isDismissable onDismiss={() => setError(null)} />
              )}
              {notice && (
                <Banner status="success" title={notice} isDismissable onDismiss={() => setNotice(null)} />
              )}
            </VStack>
          )
        }
      >
        <RuntimeStatusBar
          runtime={runtime}
          isLoading={isRuntimeLoading}
          error={runtimeError}
          onRefresh={onRefreshRuntime}
        />

        <PanelSection
          title={`Sandboxes (${sandboxes.length})`}
          description="Select a sandbox name to inspect its JSON metadata, run commands, or manage published ports."
        >
          <Table
            data={sandboxes}
            columns={columns}
            idKey="name"
            hasHover
            density="balanced"
            emptyState={
              <EmptyState
                title={isLoading ? "Loading sandboxes…" : "No sandboxes yet"}
                description={
                  isLoading
                    ? "Fetching active and stopped Docker sandboxes from speckit-sandbox."
                    : "Create a sandbox to run coding agents or commands in an isolated microVM."
                }
                icon={<Icon icon={Box} size="lg" />}
                actions={
                  !isLoading && !isReadonly ? (
                    <Button
                      label="Create sandbox"
                      variant="primary"
                      icon={<Icon icon={Plus} size="xsm" />}
                      onClick={() => setIsCreateOpen(true)}
                    />
                  ) : undefined
                }
              />
            }
          />
        </PanelSection>
      </PageFrame>

      <CreateSandboxDialog
        isOpen={isCreateOpen}
        onOpenChange={setIsCreateOpen}
        client={client}
        harnesses={harnesses}
        projects={projects}
        onCreated={(name) => {
          setNotice(`Created sandbox "${name}".`);
          setSelectedName(name);
          void loadSandboxes();
        }}
      />

      <PruneSandboxDialog
        isOpen={isPruneOpen}
        onOpenChange={setIsPruneOpen}
        client={client}
        onPruned={() => {
          setNotice("Pruned stopped sandboxes.");
          void loadSandboxes();
        }}
      />

      <Dialog
        isOpen={Boolean(removingName)}
        onOpenChange={(open) => {
          if (!open) setRemovingName(null);
        }}
        width={440}
        padding={5}
      >
        <Layout
          header={
            <DialogHeader
              title="Remove sandbox"
              onOpenChange={(open) => {
                if (!open) setRemovingName(null);
              }}
            />
          }
          content={
            <LayoutContent>
              <VStack gap={3}>
                <Text>
                  Force-remove &ldquo;{removingName ?? ""}&rdquo;? Any unfetched commits or changes inside a --clone or
                  mountless sandbox will be permanently lost.
                </Text>
                {hasUnexportedWarning && (
                  <Banner
                    status="warning"
                    title="Unexported changes detected"
                    description="This sandbox has uncommitted files or commits not yet exported to your host repository. Open the Git tab to fetch or export a branch first."
                  />
                )}
              </VStack>
            </LayoutContent>
          }
          footer={
            <LayoutFooter>
              <HStack gap={2} justify="end">
                <Button label="Cancel" variant="ghost" onClick={() => setRemovingName(null)} />
                <Button
                  label={busyName === removingName ? "Removing…" : "Remove sandbox"}
                  variant="destructive"
                  isDisabled={Boolean(busyName)}
                  onClick={() => void confirmRemove()}
                />
              </HStack>
            </LayoutFooter>
          }
        />
      </Dialog>
    </>
  );
}
