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
import { Plus, RefreshCw, Shield, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { formatSandboxError, type SandboxServiceClient } from "../../sandbox/sandbox-client";
import type { GlobalPolicyPreset, SandboxInfo, SandboxPolicyRule } from "../../sandbox/types";
import { PageFrame, PanelSection } from "../shell/page-frame";

interface SandboxPolicyViewProps {
  client: SandboxServiceClient;
  isReadonly: boolean;
}

const GLOBAL_SCOPE = "__global__";
const DEFAULT_PROTOCOL = "__default__";

export function SandboxPolicyView({ client, isReadonly }: SandboxPolicyViewProps) {
  const [globalPreset, setGlobalPreset] = useState<GlobalPolicyPreset>("unknown");
  const [rules, setRules] = useState<SandboxPolicyRule[]>([]);
  const [sandboxes, setSandboxes] = useState<SandboxInfo[]>([]);
  const [scopeFilter, setScopeFilter] = useState<string>(GLOBAL_SCOPE);
  const [isLoading, setIsLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [isAddOpen, setIsAddOpen] = useState(false);
  const [decision, setDecision] = useState<"allow" | "deny">("allow");
  const [resource, setResource] = useState("");
  const [protocol, setProtocol] = useState<string>(DEFAULT_PROTOCOL);
  const [ruleSandbox, setRuleSandbox] = useState<string>(GLOBAL_SCOPE);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const activeSandbox = scopeFilter === GLOBAL_SCOPE ? undefined : scopeFilter;

  const load = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const [policyRes, sbRes] = await Promise.all([
        client.getPolicy(activeSandbox),
        client.listSandboxes().catch(() => ({ sandboxes: [] })),
      ]);
      setGlobalPreset(policyRes.globalPreset);
      setRules(policyRes.rules);
      setSandboxes(sbRes.sandboxes);
    } catch (err) {
      setError(formatSandboxError(err));
    } finally {
      setIsLoading(false);
    }
  }, [client, activeSandbox]);

  useEffect(() => {
    void load();
  }, [load]);

  const openAddDialog = () => {
    setDecision("allow");
    setResource("");
    setProtocol(DEFAULT_PROTOCOL);
    setRuleSandbox(scopeFilter);
    setIsAddOpen(true);
  };

  const addRule = async () => {
    if (!resource.trim()) return;
    setIsSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const targetSandbox = ruleSandbox === GLOBAL_SCOPE ? undefined : ruleSandbox;
      await client.addNetworkPolicyRule({
        decision,
        resource: resource.trim(),
        ...(targetSandbox ? { sandbox: targetSandbox } : {}),
        ...(protocol !== DEFAULT_PROTOCOL ? { protocol: protocol as "tcp" | "udp" | "tcp,udp" } : {}),
      });
      setIsAddOpen(false);
      setNotice(`Added ${decision} rule for "${resource.trim()}".`);
      await load();
    } catch (err) {
      setError(formatSandboxError(err));
    } finally {
      setIsSubmitting(false);
    }
  };

  const removeRule = async (rule: SandboxPolicyRule) => {
    setBusyId(rule.id);
    setError(null);
    setNotice(null);
    try {
      await client.removeNetworkPolicyRule(rule.id, activeSandbox);
      setNotice(`Removed policy rule "${rule.id}".`);
      await load();
    } catch (err) {
      setError(formatSandboxError(err));
    } finally {
      setBusyId(null);
    }
  };

  const scopeOptions = [
    { value: GLOBAL_SCOPE, label: "Global policy" },
    ...sandboxes.map((s) => ({ value: s.name, label: `Sandbox: ${s.name}` })),
  ];

  const columns: TableColumn<SandboxPolicyRule>[] = [
    {
      key: "decision",
      header: "Decision",
      renderCell: (r) => (
        <Badge
          label={r.decision || "rule"}
          variant={r.decision === "allow" ? "success" : r.decision === "deny" ? "error" : "neutral"}
        />
      ),
    },
    {
      key: "resources",
      header: "Resources",
      renderCell: (r) => <Code>{r.resources.length > 0 ? r.resources.join(", ") : r.name || r.id}</Code>,
    },
    {
      key: "scope",
      header: "Scope",
      renderCell: (r) => <Text size="sm" color="secondary">{r.appliesTo || r.scope || "global"}</Text>,
    },
    {
      key: "id",
      header: "Rule ID",
      renderCell: (r) => <Code color="secondary">{r.id}</Code>,
    },
    {
      key: "actions",
      header: "Actions",
      align: "end",
      renderCell: (r) => (
        <IconButton
          label={`Remove rule ${r.id}`}
          tooltip="Remove rule"
          size="sm"
          variant="ghost"
          icon={<Icon icon={Trash2} size="xsm" />}
          isDisabled={isReadonly || busyId === r.id}
          onClick={() => void removeRule(r)}
        />
      ),
    },
  ];

  return (
    <>
      <PageFrame
        title="Network Policy"
        description="Inspect the global sandbox network preset and manage allow/deny outbound network rules."
        titleAccessory={
          <HStack gap={2} align="center">
            <Badge label={`Preset: ${globalPreset}`} variant={globalPreset === "balanced" ? "success" : "info"} />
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
              onClick={() => void load()}
            />
            <Button
              label="Add network rule"
              size="sm"
              variant="primary"
              icon={<Icon icon={Plus} size="xsm" />}
              isDisabled={isReadonly}
              onClick={openAddDialog}
            />
          </>
        }
        notices={
          (error || notice) && (
            <VStack gap={2}>
              {error && (
                <Banner status="error" title="Policy error" description={error} isDismissable onDismiss={() => setError(null)} />
              )}
              {notice && <Banner status="success" title={notice} isDismissable onDismiss={() => setNotice(null)} />}
            </VStack>
          )
        }
      >
        <PanelSection
          title={`Network rules (${rules.length})`}
          description="Rules govern outbound network access globally or for a specific sandbox."
          actions={
            <Selector
              label="Policy scope"
              isLabelHidden
              size="sm"
              value={scopeFilter}
              options={scopeOptions}
              onChange={(v) => v && setScopeFilter(v)}
            />
          }
        >
          <Table
            data={rules}
            columns={columns}
            idKey="id"
            hasHover
            emptyState={
              <EmptyState
                title={isLoading ? "Loading policy rules…" : "No network rules"}
                description={
                  isLoading
                    ? "Fetching network policy rules from speckit-sandbox."
                    : "Add an allow or deny rule to customize outbound network access."
                }
                icon={<Icon icon={Shield} size="lg" />}
                actions={
                  !isLoading && !isReadonly ? (
                    <Button
                      label="Add network rule"
                      variant="primary"
                      icon={<Icon icon={Plus} size="xsm" />}
                      onClick={openAddDialog}
                    />
                  ) : undefined
                }
              />
            }
          />
        </PanelSection>
      </PageFrame>

      <Dialog isOpen={isAddOpen} onOpenChange={setIsAddOpen} width={480} padding={5} purpose="form">
        <Layout
          defaultHasDividers
          header={
            <DialogHeader
              title="Add network rule"
              subtitle="Allow or deny outbound network access to a hostname, host:port, or CIDR."
              onOpenChange={setIsAddOpen}
            />
          }
          content={
            <LayoutContent>
              <VStack gap={4}>
                <Selector
                  label="Decision"
                  value={decision}
                  options={[
                    { value: "allow", label: "Allow", description: "Permit outbound traffic to this destination" },
                    { value: "deny", label: "Deny", description: "Block outbound traffic to this destination" },
                  ]}
                  isDisabled={isSubmitting}
                  onChange={(v) => {
                    if (v === "allow" || v === "deny") setDecision(v);
                  }}
                />

                <TextInput
                  label="Resource"
                  value={resource}
                  onChange={setResource}
                  placeholder="api.github.com:443 or *.example.com"
                  isRequired
                  isDisabled={isSubmitting}
                  onEnter={() => void addRule()}
                />

                <Selector
                  label="Protocol"
                  value={protocol}
                  options={[
                    { value: DEFAULT_PROTOCOL, label: "Default" },
                    { value: "tcp", label: "TCP" },
                    { value: "udp", label: "UDP" },
                    { value: "tcp,udp", label: "TCP + UDP" },
                  ]}
                  isDisabled={isSubmitting}
                  onChange={(v) => v && setProtocol(v)}
                />

                <Selector
                  label="Applies to"
                  value={ruleSandbox}
                  options={scopeOptions}
                  isDisabled={isSubmitting}
                  onChange={(v) => v && setRuleSandbox(v)}
                />
              </VStack>
            </LayoutContent>
          }
          footer={
            <LayoutFooter>
              <HStack gap={2} justify="end">
                <Button label="Cancel" variant="ghost" isDisabled={isSubmitting} onClick={() => setIsAddOpen(false)} />
                <Button
                  label={isSubmitting ? "Adding…" : "Add rule"}
                  variant="primary"
                  isDisabled={isSubmitting || !resource.trim()}
                  onClick={() => void addRule()}
                />
              </HStack>
            </LayoutFooter>
          }
        />
      </Dialog>
    </>
  );
}
