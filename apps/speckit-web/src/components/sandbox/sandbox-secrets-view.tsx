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
import { Selector } from "@astryxdesign/core/Selector";
import { Table, type TableColumn } from "@astryxdesign/core/Table";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { VStack } from "@astryxdesign/core/VStack";
import { Lock, Plus, RefreshCw, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { formatSandboxError, type SandboxServiceClient } from "../../sandbox/sandbox-client";
import type { SandboxInfo, SandboxSecretSummary } from "../../sandbox/types";
import { PageFrame, PanelSection } from "../shell/page-frame";

interface SandboxSecretsViewProps {
  client: SandboxServiceClient;
  isAdmin: boolean;
}

const ALL_SCOPE = "__all__";
const GLOBAL_SCOPE = "__global__";

function secretServiceName(secret: SandboxSecretSummary): string {
  return secret.service || secret.name || "unknown";
}

export function SandboxSecretsView({ client, isAdmin }: SandboxSecretsViewProps) {
  const [secrets, setSecrets] = useState<SandboxSecretSummary[]>([]);
  const [sandboxes, setSandboxes] = useState<SandboxInfo[]>([]);
  const [scopeFilter, setScopeFilter] = useState<string>(ALL_SCOPE);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [isSetOpen, setIsSetOpen] = useState(false);
  const [serviceName, setServiceName] = useState("");
  const [secretValue, setSecretValue] = useState("");
  const [secretSandbox, setSecretSandbox] = useState<string>(GLOBAL_SCOPE);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [removingSecret, setRemovingSecret] = useState<{ service: string; sandbox?: string } | null>(null);

  const load = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const opts =
        scopeFilter === GLOBAL_SCOPE
          ? { global: true }
          : scopeFilter === ALL_SCOPE
            ? {}
            : { sandbox: scopeFilter };
      const [secRes, sbRes] = await Promise.all([
        client.listSecrets(opts),
        client.listSandboxes().catch(() => ({ sandboxes: [] })),
      ]);
      setSecrets(secRes.secrets);
      setSandboxes(sbRes.sandboxes);
    } catch (err) {
      setError(formatSandboxError(err));
    } finally {
      setIsLoading(false);
    }
  }, [client, scopeFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  const openSetDialog = () => {
    setServiceName("");
    setSecretValue("");
    setSecretSandbox(scopeFilter !== ALL_SCOPE ? scopeFilter : GLOBAL_SCOPE);
    setIsSetOpen(true);
  };

  const submitSecret = async () => {
    if (!serviceName.trim() || !secretValue.trim()) return;
    setIsSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const targetSandbox = secretSandbox === GLOBAL_SCOPE ? undefined : secretSandbox;
      await client.setSecret(serviceName.trim(), secretValue, targetSandbox);
      setIsSetOpen(false);
      setSecretValue("");
      setNotice(`Saved secret for "${serviceName.trim()}".`);
      await load();
    } catch (err) {
      setError(formatSandboxError(err));
    } finally {
      setIsSubmitting(false);
    }
  };

  const confirmRemove = async () => {
    if (!removingSecret) return;
    setIsSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      await client.removeSecret(removingSecret.service, removingSecret.sandbox);
      setNotice(`Removed secret "${removingSecret.service}".`);
      setRemovingSecret(null);
      await load();
    } catch (err) {
      setError(formatSandboxError(err));
    } finally {
      setIsSubmitting(false);
    }
  };

  const filterOptions = [
    { value: ALL_SCOPE, label: "All secrets" },
    { value: GLOBAL_SCOPE, label: "Global only" },
    ...sandboxes.map((s) => ({ value: s.name, label: `Sandbox: ${s.name}` })),
  ];

  const targetOptions = [
    { value: GLOBAL_SCOPE, label: "Global (all sandboxes)" },
    ...sandboxes.map((s) => ({ value: s.name, label: `Sandbox: ${s.name}` })),
  ];

  const columns: TableColumn<SandboxSecretSummary>[] = [
    {
      key: "service",
      header: "Service",
      renderCell: (s) => <Code>{secretServiceName(s)}</Code>,
    },
    {
      key: "scope",
      header: "Scope",
      renderCell: (s) => (
        <Badge
          label={s.sandbox ? `sandbox: ${s.sandbox}` : s.scope || "global"}
          variant={s.sandbox ? "info" : "neutral"}
        />
      ),
    },
    {
      key: "envName",
      header: "Env Variable",
      renderCell: (s) => <Code color="secondary">{s.envName || "—"}</Code>,
    },
    {
      key: "host",
      header: "Host",
      renderCell: (s) => <Text size="sm" color="secondary">{s.host || "—"}</Text>,
    },
    {
      key: "actions",
      header: "Actions",
      align: "end",
      renderCell: (s) => {
        const svc = secretServiceName(s);
        return (
          <IconButton
            label={`Remove secret ${svc}`}
            tooltip={isAdmin ? "Remove secret" : "Admin token required"}
            size="sm"
            variant="ghost"
            icon={<Icon icon={Trash2} size="xsm" />}
            isDisabled={!isAdmin}
            onClick={() => setRemovingSecret({ service: svc, sandbox: s.sandbox })}
          />
        );
      },
    },
  ];

  return (
    <>
      <PageFrame
        title="Secrets"
        description="Manage Docker Sandbox service secret metadata. Secret values are write-only and never returned by the API."
        titleAccessory={!isAdmin ? <Badge label="Admin required to edit" variant="warning" /> : undefined}
        actions={
          <>
            <Button
              label="Refresh"
              size="sm"
              variant="secondary"
              icon={<Icon icon={RefreshCw} size="xsm" />}
              isDisabled={isLoading}
              onClick={() => void load()}
            />
            <Button
              label="Set secret"
              size="sm"
              variant="primary"
              icon={<Icon icon={Plus} size="xsm" />}
              isDisabled={!isAdmin}
              onClick={openSetDialog}
            />
          </>
        }
        notices={
          (error || notice || !isAdmin) && (
            <VStack gap={2}>
              {!isAdmin && (
                <Banner
                  status="info"
                  title="Read-only secrets view"
                  description="Setting or removing sandbox secrets requires an admin bearer token."
                />
              )}
              {error && (
                <Banner status="error" title="Secrets error" description={error} isDismissable onDismiss={() => setError(null)} />
              )}
              {notice && <Banner status="success" title={notice} isDismissable onDismiss={() => setNotice(null)} />}
            </VStack>
          )
        }
      >
        <PanelSection
          title={`Configured secrets (${secrets.length})`}
          description="Secrets are injected securely by the sbx proxy without exposing raw credentials to the sandbox."
          actions={
            <Selector
              label="Filter secrets"
              isLabelHidden
              size="sm"
              value={scopeFilter}
              options={filterOptions}
              onChange={(v) => v && setScopeFilter(v)}
            />
          }
        >
          <Table
            data={secrets}
            columns={columns}
            idKey={(s) => `${secretServiceName(s)}:${s.sandbox ?? s.scope ?? "global"}`}
            hasHover
            emptyState={
              <EmptyState
                title={isLoading ? "Loading secrets…" : "No secrets configured"}
                description={
                  isLoading
                    ? "Fetching secret metadata from speckit-sandbox."
                    : "Add a service secret (such as anthropic, openai, or github) for sandboxed agents."
                }
                icon={<Icon icon={Lock} size="lg" />}
                actions={
                  !isLoading && isAdmin ? (
                    <Button
                      label="Set secret"
                      variant="primary"
                      icon={<Icon icon={Plus} size="xsm" />}
                      onClick={openSetDialog}
                    />
                  ) : undefined
                }
              />
            }
          />
        </PanelSection>
      </PageFrame>

      <Dialog isOpen={isSetOpen} onOpenChange={setIsSetOpen} width={480} padding={5} purpose="form">
        <Layout
          defaultHasDividers
          header={
            <DialogHeader
              title="Set service secret"
              subtitle="Secret values are sent over loopback to speckit-sandbox and stored via sbx secret set."
              onOpenChange={setIsSetOpen}
            />
          }
          content={
            <LayoutContent>
              <VStack gap={4}>
                <TextInput
                  label="Service"
                  value={serviceName}
                  onChange={setServiceName}
                  placeholder="anthropic, openai, github…"
                  isRequired
                  isDisabled={isSubmitting}
                />

                <TextInput
                  label="Secret value"
                  type="password"
                  value={secretValue}
                  onChange={setSecretValue}
                  placeholder="Paste API key or token"
                  isRequired
                  isDisabled={isSubmitting}
                  onEnter={() => void submitSecret()}
                />

                <Selector
                  label="Scope"
                  value={secretSandbox}
                  options={targetOptions}
                  isDisabled={isSubmitting}
                  onChange={(v) => v && setSecretSandbox(v)}
                />
              </VStack>
            </LayoutContent>
          }
          footer={
            <LayoutFooter>
              <HStack gap={2} justify="end">
                <Button label="Cancel" variant="ghost" isDisabled={isSubmitting} onClick={() => setIsSetOpen(false)} />
                <Button
                  label={isSubmitting ? "Saving…" : "Save secret"}
                  variant="primary"
                  isDisabled={isSubmitting || !serviceName.trim() || !secretValue.trim()}
                  onClick={() => void submitSecret()}
                />
              </HStack>
            </LayoutFooter>
          }
        />
      </Dialog>

      <Dialog
        isOpen={Boolean(removingSecret)}
        onOpenChange={(open) => {
          if (!open) setRemovingSecret(null);
        }}
        width={440}
        padding={5}
      >
        <Layout
          header={
            <DialogHeader
              title="Remove secret"
              onOpenChange={(open) => {
                if (!open) setRemovingSecret(null);
              }}
            />
          }
          content={
            <LayoutContent>
              <Text>
                Remove secret &ldquo;{removingSecret?.service ?? ""}&rdquo;
                {removingSecret?.sandbox ? ` from sandbox "${removingSecret.sandbox}"` : ""}?
              </Text>
            </LayoutContent>
          }
          footer={
            <LayoutFooter>
              <HStack gap={2} justify="end">
                <Button label="Cancel" variant="ghost" onClick={() => setRemovingSecret(null)} />
                <Button
                  label={isSubmitting ? "Removing…" : "Remove secret"}
                  variant="destructive"
                  isDisabled={isSubmitting}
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
