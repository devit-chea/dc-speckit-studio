import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Code } from "@astryxdesign/core/Code";
import { Collapsible } from "@astryxdesign/core/Collapsible";
import { Divider } from "@astryxdesign/core/Divider";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Link } from "@astryxdesign/core/Link";
import { Spinner } from "@astryxdesign/core/Spinner";
import { StackItem } from "@astryxdesign/core/Stack";
import { Switch } from "@astryxdesign/core/Switch";
import { Text } from "@astryxdesign/core/Text";
import { TextArea } from "@astryxdesign/core/TextArea";
import { TextInput } from "@astryxdesign/core/TextInput";
import { VStack } from "@astryxdesign/core/VStack";
import { isRegistryVersionUpdateAvailable } from "@speckit-studio/contracts/acp";
import { ArrowUpCircle, Download, Plug, Plus, RefreshCw, Search, Terminal, Trash2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { announceAgentCatalogChanged } from "../../acp/agent-catalog-events";
import type { AcpGatewayClient } from "../../acp/gateway-client";
import type { AcpAgentSource, AcpRegistrySearchEntry, AgentListing } from "../../acp/types";
import { HarnessLogo } from "../agent/harness-logo";

const REGISTRY_SEARCH_DEBOUNCE_MS = 250;
const AGENT_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const ENV_KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/;

export interface HarnessesPanelProps {
  isOpen: boolean;
  gateway?: AcpGatewayClient | null;
  initialAgents?: AgentListing[];
  initialRegistryEntries?: AcpRegistrySearchEntry[];
  onOpenConnection: () => void;
}

function errorMessageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function sourceBadgeLabel(source?: AcpAgentSource): string {
  switch (source) {
    case "registry":
      return "Registry";
    case "local":
      return "Local";
    default:
      return "Built-in";
  }
}

function formatVersionLabel(version?: string | null): string | null {
  const trimmed = version?.trim();
  if (!trimmed) return null;
  return /^v/i.test(trimmed) ? trimmed : `v${trimmed}`;
}

function formatCommandPreview(agent: AgentListing): string {
  return [agent.command, ...(agent.args ?? [])].filter(Boolean).join(" ");
}

function safeExternalUrl(url?: string | null): string | null {
  const trimmed = url?.trim();
  if (!trimmed) return null;
  return trimmed.startsWith("https://") || trimmed.startsWith("http://") ? trimmed : null;
}

/** Split space-separated CLI arguments, preserving single- or double-quoted tokens. */
export function parseArgsInput(raw: string): string[] {
  const result: string[] = [];
  const pattern = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(raw)) !== null) {
    const token = match[1] ?? match[2] ?? match[3] ?? "";
    if (token.length > 0) result.push(token);
  }
  return result;
}

/** Parse newline-separated `KEY=VALUE` environment variable entries. */
export function parseEnvLines(raw: string): { env?: Record<string, string>; error?: string } {
  const lines = raw.split(/\r?\n/);
  const env: Record<string, string> = {};
  let count = 0;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    const eqIndex = line.indexOf("=");
    if (eqIndex <= 0) {
      return { error: `Invalid environment entry "${line}". Expected KEY=VALUE.` };
    }
    const key = line.slice(0, eqIndex).trim();
    const value = line.slice(eqIndex + 1);
    if (!ENV_KEY_PATTERN.test(key)) {
      return { error: `Invalid environment variable name "${key}".` };
    }
    env[key] = value;
    count += 1;
    if (count > 64) {
      return { error: "At most 64 environment variables are allowed." };
    }
  }

  return count > 0 ? { env } : {};
}

function availabilityBadge(agent: AgentListing): { label: string; variant: "success" | "warning" | "neutral" } {
  if (agent.enabled === false) {
    return { label: "Disabled", variant: "neutral" };
  }
  if (agent.isAvailable) {
    return { label: "Available", variant: "success" };
  }
  return { label: "Not found", variant: "warning" };
}

function registryDistributionBadge(
  entry: AcpRegistrySearchEntry,
): { label: string; variant: "neutral" | "warning" } | null {
  if (!entry.compatible) {
    return { label: "Unsupported OS", variant: "warning" };
  }
  const dist = entry.preferredDistribution ?? entry.distributions[0] ?? null;
  return dist ? { label: dist, variant: "neutral" } : null;
}

function resolveAgentUpdateState(
  agent: AgentListing,
  registryById: ReadonlyMap<string, AcpRegistrySearchEntry>,
): { latestVersion: string | null; updateAvailable: boolean } {
  if (agent.source !== "registry") {
    return { latestVersion: null, updateAvailable: false };
  }
  const registryEntry = agent.registryAgentId ? registryById.get(agent.registryAgentId) : undefined;
  const latestVersion = registryEntry?.version ?? agent.latestVersion ?? null;
  const updateAvailable = latestVersion
    ? isRegistryVersionUpdateAvailable(agent.installedVersion, latestVersion)
    : Boolean(agent.updateAvailable);
  return { latestVersion, updateAvailable };
}

/** Settings pane for managing built-in, ACP Registry, and local ACP harnesses. */
export function HarnessesPanel({
  isOpen,
  gateway = null,
  initialAgents,
  initialRegistryEntries,
  onOpenConnection,
}: HarnessesPanelProps) {
  const [agents, setAgents] = useState<AgentListing[]>(() => initialAgents ?? []);
  const [isLoadingAgents, setIsLoadingAgents] = useState(() => Boolean(gateway && initialAgents === undefined));
  const [isRefreshingAgents, setIsRefreshingAgents] = useState(false);
  const [agentsError, setAgentsError] = useState<string | null>(null);
  const [agentsStatus, setAgentsStatus] = useState<string | null>(null);
  const [busyAgentId, setBusyAgentId] = useState<string | null>(null);
  const [upgradingAgentId, setUpgradingAgentId] = useState<string | null>(null);
  const [isUpgradingAll, setIsUpgradingAll] = useState(false);

  const [registryQuery, setRegistryQuery] = useState("");
  const [registryEntries, setRegistryEntries] = useState<AcpRegistrySearchEntry[]>(() => initialRegistryEntries ?? []);
  const [isLoadingRegistry, setIsLoadingRegistry] = useState(() =>
    Boolean(gateway && initialRegistryEntries === undefined),
  );
  const [registryError, setRegistryError] = useState<string | null>(null);
  const [installingRegistryId, setInstallingRegistryId] = useState<string | null>(null);
  const hasLoadedRegistryRef = useRef(initialRegistryEntries !== undefined);

  const [localId, setLocalId] = useState("");
  const [localLabel, setLocalLabel] = useState("");
  const [localCommand, setLocalCommand] = useState("");
  const [localArgs, setLocalArgs] = useState("");
  const [localEnv, setLocalEnv] = useState("");
  const [isCreatingLocal, setIsCreatingLocal] = useState(false);
  const [localFormError, setLocalFormError] = useState<string | null>(null);
  const [localFormStatus, setLocalFormStatus] = useState<string | null>(null);

  const loadAgents = useCallback(
    async (opts: { refresh?: boolean; silent?: boolean } = {}) => {
      if (!gateway) return;
      if (opts.refresh) setIsRefreshingAgents(true);
      else if (!opts.silent) setIsLoadingAgents(true);
      setAgentsError(null);
      try {
        const res = await gateway.listAgents({ includeDisabled: true, refresh: opts.refresh });
        setAgents(res.agents);
      } catch (error) {
        setAgentsError(errorMessageOf(error));
      } finally {
        setIsLoadingAgents(false);
        setIsRefreshingAgents(false);
      }
    },
    [gateway],
  );

  const loadRegistry = useCallback(
    async (opts: { query?: string; refresh?: boolean; signal?: AbortSignal } = {}) => {
      if (!gateway) return;
      setIsLoadingRegistry(true);
      setRegistryError(null);
      try {
        const res = await gateway.searchAcpRegistry({
          query: opts.query,
          refresh: opts.refresh,
          signal: opts.signal,
        });
        if (opts.signal?.aborted) return;
        setRegistryEntries(res.agents);
        hasLoadedRegistryRef.current = true;
      } catch (error) {
        if (opts.signal?.aborted) return;
        setRegistryError(errorMessageOf(error));
      } finally {
        if (!opts.signal?.aborted) {
          setIsLoadingRegistry(false);
        }
      }
    },
    [gateway],
  );

  useEffect(() => {
    if (!isOpen || !gateway) return;
    void loadAgents({ refresh: false, silent: agents.length > 0 });
  }, [isOpen, gateway, loadAgents]);

  useEffect(() => {
    if (!isOpen || !gateway) return;
    const controller = new AbortController();
    const delayMs = hasLoadedRegistryRef.current ? REGISTRY_SEARCH_DEBOUNCE_MS : 0;
    const timer = window.setTimeout(() => {
      void loadRegistry({ query: registryQuery, signal: controller.signal });
    }, delayMs);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [isOpen, gateway, registryQuery, loadRegistry]);

  const registryById = useMemo(
    () => new Map(registryEntries.map((entry) => [entry.id, entry])),
    [registryEntries],
  );

  const outdatedRegistryAgents = useMemo(
    () => agents.filter((agent) => resolveAgentUpdateState(agent, registryById).updateAvailable),
    [agents, registryById],
  );

  if (!gateway) {
    return (
      <Card variant="muted" padding={4} width="100%">
        <EmptyState
          icon={<Icon icon={Plug} size="lg" color="secondary" />}
          title="Agent gateway disconnected"
          description="Connect the agent gateway to install agents from the ACP Registry, manage configured harnesses, or add local ACP commands."
          isCompact
          actions={
            <Button
              label="Open Connection settings"
              size="sm"
              variant="secondary"
              icon={<Icon icon={Plug} size="xsm" />}
              onClick={onOpenConnection}
            />
          }
        />
      </Card>
    );
  }

  const handleToggleEnabled = async (agent: AgentListing, nextEnabled: boolean) => {
    setBusyAgentId(agent.id);
    setAgentsError(null);
    try {
      const { agent: updated } = await gateway.updateAgentConfig(agent.id, { enabled: nextEnabled });
      setAgents((prev) => prev.map((item) => (item.id === agent.id ? updated : item)));
      setRegistryEntries((prev) =>
        prev.map((entry) => (entry.installedAgentId === agent.id ? { ...entry, enabled: nextEnabled } : entry)),
      );
      announceAgentCatalogChanged();
    } catch (error) {
      setAgentsError(errorMessageOf(error));
    } finally {
      setBusyAgentId(null);
    }
  };

  const handleDeleteAgent = async (agent: AgentListing) => {
    setBusyAgentId(agent.id);
    setAgentsError(null);
    setAgentsStatus(null);
    try {
      await gateway.deleteAgentConfig(agent.id);
      setAgents((prev) => prev.filter((item) => item.id !== agent.id));
      setRegistryEntries((prev) =>
        prev.map((entry) =>
          entry.installedAgentId === agent.id || entry.id === agent.registryAgentId
            ? {
                ...entry,
                installed: false,
                installedAgentId: null,
                installedVersion: null,
                updateAvailable: false,
                enabled: false,
              }
            : entry,
        ),
      );
      announceAgentCatalogChanged();
    } catch (error) {
      setAgentsError(errorMessageOf(error));
    } finally {
      setBusyAgentId(null);
    }
  };

  const applyUpgradedAgentState = (updated: AgentListing) => {
    setAgents((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
    setRegistryEntries((prev) =>
      prev.map((entry) => {
        if (entry.installedAgentId !== updated.id && entry.id !== updated.registryAgentId) return entry;
        const nextVersion = updated.latestVersion ?? updated.installedVersion ?? entry.version;
        const nextInstalledVersion = updated.installedVersion ?? nextVersion;
        return {
          ...entry,
          version: nextVersion,
          installed: true,
          installedAgentId: entry.installedAgentId ?? updated.id,
          installedVersion: nextInstalledVersion,
          updateAvailable: isRegistryVersionUpdateAvailable(nextInstalledVersion, nextVersion),
          enabled: updated.enabled !== false,
        };
      }),
    );
  };

  const handleUpgradeAgent = async (agent: AgentListing, opts: { force?: boolean } = {}) => {
    setUpgradingAgentId(agent.id);
    setAgentsError(null);
    setAgentsStatus(null);
    setRegistryError(null);
    try {
      const res = await gateway.upgradeRegistryAgent(agent.id, opts.force ? { force: true } : {});
      applyUpgradedAgentState(res.agent);
      const prevLabel = formatVersionLabel(res.previousVersion);
      const currLabel = formatVersionLabel(res.currentVersion);
      if (res.upgraded && prevLabel && currLabel && prevLabel !== currLabel) {
        setAgentsStatus(`Updated ${res.agent.label} from ${prevLabel} to ${currLabel}.`);
      } else if (res.upgraded && currLabel) {
        setAgentsStatus(`Reinstalled ${res.agent.label} (${currLabel}).`);
      } else if (currLabel) {
        setAgentsStatus(`${res.agent.label} is already up to date (${currLabel}).`);
      }
      announceAgentCatalogChanged();
    } catch (error) {
      setAgentsError(errorMessageOf(error));
    } finally {
      setUpgradingAgentId(null);
    }
  };

  const handleUpgradeAllOutdated = async () => {
    if (outdatedRegistryAgents.length === 0) return;
    setIsUpgradingAll(true);
    setAgentsError(null);
    setAgentsStatus(null);
    setRegistryError(null);

    let upgradedCount = 0;
    const failures: string[] = [];
    try {
      for (const agent of outdatedRegistryAgents) {
        setUpgradingAgentId(agent.id);
        try {
          const res = await gateway.upgradeRegistryAgent(agent.id);
          applyUpgradedAgentState(res.agent);
          if (res.upgraded) upgradedCount += 1;
        } catch (error) {
          failures.push(`${agent.label}: ${errorMessageOf(error)}`);
        }
      }
      if (upgradedCount > 0) {
        setAgentsStatus(
          upgradedCount === 1
            ? "Updated 1 ACP Registry harness."
            : `Updated ${upgradedCount} ACP Registry harnesses.`,
        );
        announceAgentCatalogChanged();
      }
      if (failures.length > 0) {
        setAgentsError(`Failed to update: ${failures.join("; ")}`);
      }
    } finally {
      setUpgradingAgentId(null);
      setIsUpgradingAll(false);
    }
  };

  const handleInstallRegistryAgent = async (entry: AcpRegistrySearchEntry) => {
    setInstallingRegistryId(entry.id);
    setRegistryError(null);
    setAgentsStatus(null);
    try {
      const { agent } = await gateway.installRegistryAgent({
        registryAgentId: entry.id,
        distribution: "auto",
        enabled: true,
      });
      setRegistryEntries((prev) =>
        prev.map((item) =>
          item.id === entry.id
            ? {
                ...item,
                installed: true,
                installedAgentId: agent.id,
                installedVersion: agent.installedVersion ?? item.version,
                updateAvailable: false,
                enabled: true,
              }
            : item,
        ),
      );
      await loadAgents({ refresh: false, silent: true });
      announceAgentCatalogChanged();
    } catch (error) {
      setRegistryError(errorMessageOf(error));
    } finally {
      setInstallingRegistryId(null);
    }
  };

  const handleUpgradeRegistryEntry = async (entry: AcpRegistrySearchEntry) => {
    if (!entry.installedAgentId) return;
    setInstallingRegistryId(entry.id);
    setUpgradingAgentId(entry.installedAgentId);
    setRegistryError(null);
    setAgentsError(null);
    setAgentsStatus(null);
    try {
      const res = await gateway.upgradeRegistryAgent(entry.installedAgentId);
      applyUpgradedAgentState(res.agent);
      await loadAgents({ refresh: false, silent: true });
      const prevLabel = formatVersionLabel(res.previousVersion);
      const currLabel = formatVersionLabel(res.currentVersion);
      if (res.upgraded && prevLabel && currLabel && prevLabel !== currLabel) {
        setAgentsStatus(`Updated ${res.agent.label} from ${prevLabel} to ${currLabel}.`);
      }
      announceAgentCatalogChanged();
    } catch (error) {
      setRegistryError(errorMessageOf(error));
    } finally {
      setInstallingRegistryId(null);
      setUpgradingAgentId(null);
    }
  };

  const handleCreateLocalAgent = async () => {
    const trimmedId = localId.trim();
    const trimmedLabel = localLabel.trim();
    const trimmedCommand = localCommand.trim();

    if (!AGENT_ID_PATTERN.test(trimmedId)) {
      setLocalFormError(
        "Agent ID must start with a lowercase letter or digit and use only lowercase letters, digits, '.', '_', or '-'.",
      );
      return;
    }
    if (!trimmedLabel) {
      setLocalFormError("Display name is required.");
      return;
    }
    if (!trimmedCommand) {
      setLocalFormError("Command is required.");
      return;
    }

    const parsedEnv = parseEnvLines(localEnv);
    if (parsedEnv.error) {
      setLocalFormError(parsedEnv.error);
      return;
    }

    setIsCreatingLocal(true);
    setLocalFormError(null);
    setLocalFormStatus(null);
    try {
      await gateway.createLocalAgent({
        id: trimmedId,
        label: trimmedLabel,
        description: "",
        command: trimmedCommand,
        args: parseArgsInput(localArgs),
        ...(parsedEnv.env ? { env: parsedEnv.env } : {}),
        enabled: true,
      });
      setLocalId("");
      setLocalLabel("");
      setLocalCommand("");
      setLocalArgs("");
      setLocalEnv("");
      setLocalFormStatus(`Added local harness "${trimmedLabel}".`);
      await loadAgents({ refresh: false, silent: true });
      announceAgentCatalogChanged();
    } catch (error) {
      setLocalFormError(errorMessageOf(error));
    } finally {
      setIsCreatingLocal(false);
    }
  };

  const isAnyUpgradeRunning = isUpgradingAll || upgradingAgentId !== null || installingRegistryId !== null;

  return (
    <VStack gap={5}>
      <VStack gap={1.5}>
        <HStack justify="between" align="center" gap={2}>
          <Text type="supporting" weight="semibold" color="secondary">
            Configured harnesses
          </Text>
          <HStack gap={1.5} align="center">
            {outdatedRegistryAgents.length > 0 && (
              <Button
                label={isUpgradingAll ? "Updating…" : `Update all (${outdatedRegistryAgents.length})`}
                size="sm"
                variant="secondary"
                isDisabled={isAnyUpgradeRunning || isRefreshingAgents || isLoadingAgents}
                icon={
                  isUpgradingAll ? (
                    <Spinner size="sm" aria-label="Updating outdated ACP Registry harnesses" />
                  ) : (
                    <Icon icon={ArrowUpCircle} size="xsm" />
                  )
                }
                onClick={() => void handleUpgradeAllOutdated()}
              />
            )}
            <Button
              label={isRefreshingAgents ? "Refreshing…" : "Refresh"}
              size="sm"
              variant="ghost"
              isDisabled={isRefreshingAgents || isLoadingAgents || isUpgradingAll}
              icon={
                isRefreshingAgents ? (
                  <Spinner size="sm" aria-label="Refreshing configured harnesses" />
                ) : (
                  <Icon icon={RefreshCw} size="xsm" />
                )
              }
              onClick={() => {
                void loadAgents({ refresh: true });
                void loadRegistry({ query: registryQuery, refresh: true });
              }}
            />
          </HStack>
        </HStack>

        {agentsError && (
          <Text type="supporting" color="secondary" className="sk-delegated-task-status-failed" role="alert">
            {agentsError}
          </Text>
        )}

        {agentsStatus && (
          <Text type="supporting" color="secondary" role="status">
            {agentsStatus}
          </Text>
        )}

        <Card padding={0} width="100%" variant="muted">
          {isLoadingAgents && agents.length === 0 ? (
            <HStack padding={4} gap={2} align="center">
              <Spinner size="sm" aria-label="Loading configured harnesses" />
              <Text type="supporting" color="secondary">
                Loading configured harnesses…
              </Text>
            </HStack>
          ) : agents.length === 0 ? (
            <VStack padding={4}>
              <Text type="supporting" color="secondary">
                No harnesses configured yet. Install one from the ACP Registry or add a local ACP command below.
              </Text>
            </VStack>
          ) : (
            <VStack as="ul" role="list" gap={0}>
              {agents.map((agent, index) => {
                const status = availabilityBadge(agent);
                const versionLabel = formatVersionLabel(agent.installedVersion);
                const updateState = resolveAgentUpdateState(agent, registryById);
                const latestVersionLabel = formatVersionLabel(updateState.latestVersion);
                const isBusy = busyAgentId === agent.id;
                const isUpgrading = upgradingAgentId === agent.id;
                const isRowDisabled = isBusy || isUpgrading || isUpgradingAll;
                const commandPreview = formatCommandPreview(agent);

                return (
                  <VStack key={agent.id} as="li" gap={0}>
                    {index > 0 && <Divider variant="subtle" />}
                    <HStack padding={4} gap={3} align="start" justify="between">
                      <StackItem size="fill">
                        <HStack gap={2} align="start">
                          <VStack paddingBlockStart={0.5}>
                            <HarnessLogo harness={agent.id} iconUrl={agent.iconUrl} size="sm" />
                          </VStack>
                          <VStack gap={1}>
                            <HStack gap={1.5} align="center" wrap="wrap">
                              <Text type="label">{agent.label}</Text>
                              <Badge label={sourceBadgeLabel(agent.source)} variant="neutral" />
                              {versionLabel && <Badge label={versionLabel} variant="neutral" />}
                              {updateState.updateAvailable && latestVersionLabel && (
                                <Badge label={`Update ${latestVersionLabel}`} variant="info" />
                              )}
                              <Badge label={status.label} variant={status.variant} />
                            </HStack>
                            {commandPreview && (
                              <Text type="supporting" color="secondary" maxLines={1}>
                                <Code size="inherit" color="inherit">
                                  {commandPreview}
                                </Code>
                              </Text>
                            )}
                            {!agent.isAvailable && agent.enabled !== false && agent.installHint && (
                              <Text type="supporting" color="secondary">
                                {agent.installHint}
                              </Text>
                            )}
                          </VStack>
                        </HStack>
                      </StackItem>

                      <StackItem size="static">
                        <HStack gap={1.5} align="center">
                          {agent.source === "registry" && updateState.updateAvailable && (
                            <Button
                              label={isUpgrading ? "Updating…" : "Update"}
                              size="sm"
                              variant="secondary"
                              isDisabled={isAnyUpgradeRunning || isBusy}
                              icon={
                                isUpgrading ? (
                                  <Spinner size="sm" aria-label={`Updating ${agent.label}`} />
                                ) : (
                                  <Icon icon={ArrowUpCircle} size="xsm" />
                                )
                              }
                              onClick={() => void handleUpgradeAgent(agent)}
                            />
                          )}
                          {agent.source === "registry" && !updateState.updateAvailable && !agent.isAvailable && (
                            <Button
                              label={isUpgrading ? "Reinstalling…" : "Reinstall"}
                              size="sm"
                              variant="secondary"
                              isDisabled={isAnyUpgradeRunning || isBusy}
                              icon={
                                isUpgrading ? (
                                  <Spinner size="sm" aria-label={`Reinstalling ${agent.label}`} />
                                ) : (
                                  <Icon icon={RefreshCw} size="xsm" />
                                )
                              }
                              onClick={() => void handleUpgradeAgent(agent, { force: true })}
                            />
                          )}
                          <Switch
                            label={`Enable ${agent.label}`}
                            isLabelHidden
                            size="sm"
                            value={agent.enabled !== false}
                            isDisabled={isRowDisabled}
                            isLoading={isBusy}
                            onChange={(checked) => void handleToggleEnabled(agent, checked)}
                          />
                          {agent.canUninstall && (
                            <IconButton
                              label={`Uninstall ${agent.label}`}
                              tooltip={agent.source === "registry" ? "Uninstall registry harness" : "Remove local harness"}
                              size="sm"
                              variant="ghost"
                              isDisabled={isRowDisabled}
                              icon={
                                isBusy ? (
                                  <Spinner size="sm" aria-label={`Removing ${agent.label}`} />
                                ) : (
                                  <Icon icon={Trash2} size="xsm" />
                                )
                              }
                              onClick={() => void handleDeleteAgent(agent)}
                            />
                          )}
                        </HStack>
                      </StackItem>
                    </HStack>
                  </VStack>
                );
              })}
            </VStack>
          )}
        </Card>
      </VStack>

      <VStack gap={1.5}>
        <HStack justify="between" align="center" gap={2}>
          <Text type="supporting" weight="semibold" color="secondary">
            Install from ACP Registry
          </Text>
          <Button
            label={isLoadingRegistry ? "Refreshing…" : "Refresh"}
            size="sm"
            variant="ghost"
            isDisabled={isLoadingRegistry}
            icon={
              isLoadingRegistry ? (
                <Spinner size="sm" aria-label="Refreshing ACP Registry" />
              ) : (
                <Icon icon={RefreshCw} size="xsm" />
              )
            }
            onClick={() => void loadRegistry({ query: registryQuery, refresh: true })}
          />
        </HStack>

        <Card padding={0} width="100%" variant="muted">
          <VStack padding={3} gap={2}>
            <TextInput
              label="Search ACP Registry"
              isLabelHidden
              size="sm"
              width="100%"
              placeholder="Search ACP Registry agents…"
              hasClear
              startIcon={<Icon icon={Search} size="xsm" color="secondary" />}
              value={registryQuery}
              onChange={setRegistryQuery}
            />
            {registryError && (
              <Text type="supporting" color="secondary" className="sk-delegated-task-status-failed" role="alert">
                {registryError}
              </Text>
            )}
          </VStack>

          <Divider variant="subtle" />

          {isLoadingRegistry && registryEntries.length === 0 ? (
            <HStack padding={4} gap={2} align="center">
              <Spinner size="sm" aria-label="Searching ACP Registry" />
              <Text type="supporting" color="secondary">
                Loading ACP Registry catalog…
              </Text>
            </HStack>
          ) : registryEntries.length === 0 ? (
            <VStack padding={4}>
              <Text type="supporting" color="secondary">
                {registryQuery.trim()
                  ? `No ACP Registry agents matched "${registryQuery.trim()}".`
                  : "No ACP Registry entries available."}
              </Text>
            </VStack>
          ) : (
            <VStack as="ul" role="list" gap={0} className="sk-harnesses-registry-list">
              {registryEntries.map((entry, index) => {
                const distBadge = registryDistributionBadge(entry);
                const versionLabel = formatVersionLabel(entry.version);
                const installedVersionLabel = formatVersionLabel(entry.installedVersion);
                const docsUrl = safeExternalUrl(entry.website) ?? safeExternalUrl(entry.repository);
                const docsLabel = safeExternalUrl(entry.website) ? "Docs" : "Repository";
                const isInstalling = installingRegistryId === entry.id;
                const isUpdatingEntry =
                  isInstalling || (entry.installedAgentId !== null && upgradingAgentId === entry.installedAgentId);
                const canUpdateEntry = Boolean(entry.installed && entry.updateAvailable && entry.installedAgentId);

                return (
                  <VStack key={entry.id} as="li" gap={0}>
                    {index > 0 && <Divider variant="subtle" />}
                    <HStack padding={4} gap={3} align="start" justify="between">
                      <StackItem size="fill">
                        <HStack gap={2} align="start">
                          <VStack paddingBlockStart={0.5}>
                            <HarnessLogo harness={entry.id} iconUrl={entry.iconUrl} size="sm" />
                          </VStack>
                          <VStack gap={1}>
                            <HStack gap={1.5} align="center" wrap="wrap">
                              <Text type="label">{entry.name}</Text>
                              {versionLabel && <Badge label={versionLabel} variant="neutral" />}
                              {canUpdateEntry && installedVersionLabel && (
                                <Badge label={`Installed ${installedVersionLabel}`} variant="info" />
                              )}
                              {distBadge && <Badge label={distBadge.label} variant={distBadge.variant} />}
                            </HStack>
                            {entry.description && (
                              <Text type="supporting" color="secondary" maxLines={2}>
                                {entry.description}
                              </Text>
                            )}
                            {docsUrl && (
                              <HStack gap={2} align="center">
                                <Link href={docsUrl} isExternalLink>
                                  {docsLabel}
                                </Link>
                              </HStack>
                            )}
                          </VStack>
                        </HStack>
                      </StackItem>

                      <StackItem size="static">
                        {canUpdateEntry ? (
                          <Button
                            label={isUpdatingEntry ? "Updating…" : "Update"}
                            size="sm"
                            variant="secondary"
                            isDisabled={!entry.compatible || isAnyUpgradeRunning}
                            icon={
                              isUpdatingEntry ? (
                                <Spinner size="sm" aria-label={`Updating ${entry.name}`} />
                              ) : (
                                <Icon icon={ArrowUpCircle} size="xsm" />
                              )
                            }
                            onClick={() => void handleUpgradeRegistryEntry(entry)}
                          />
                        ) : entry.installed ? (
                          <Badge label="Installed" variant="success" />
                        ) : (
                          <Button
                            label={isInstalling ? "Installing…" : "Install"}
                            size="sm"
                            variant="secondary"
                            isDisabled={!entry.compatible || isAnyUpgradeRunning}
                            icon={
                              isInstalling ? (
                                <Spinner size="sm" aria-label={`Installing ${entry.name}`} />
                              ) : (
                                <Icon icon={Download} size="xsm" />
                              )
                            }
                            onClick={() => void handleInstallRegistryAgent(entry)}
                          />
                        )}
                      </StackItem>
                    </HStack>
                  </VStack>
                );
              })}
            </VStack>
          )}
        </Card>
      </VStack>

      <VStack gap={1.5}>
        <Text type="supporting" weight="semibold" color="secondary">
          Custom local command
        </Text>
        <Card padding={4} width="100%" variant="muted">
          <Collapsible
            defaultIsOpen={false}
            trigger={
              <HStack gap={2} align="center">
                <Icon icon={Terminal} size="sm" color="secondary" />
                <Text type="label">Add Local ACP Command</Text>
              </HStack>
            }
          >
            <VStack gap={3} paddingBlockStart={3}>
              <HStack gap={3} wrap="wrap">
                <StackItem size="fill">
                  <TextInput
                    label="Agent ID"
                    size="sm"
                    width="100%"
                    placeholder="my-acp"
                    value={localId}
                    onChange={(value) => {
                      setLocalId(value);
                      setLocalFormError(null);
                      setLocalFormStatus(null);
                    }}
                  />
                </StackItem>
                <StackItem size="fill">
                  <TextInput
                    label="Display name"
                    size="sm"
                    width="100%"
                    placeholder="My ACP Agent"
                    value={localLabel}
                    onChange={(value) => {
                      setLocalLabel(value);
                      setLocalFormError(null);
                      setLocalFormStatus(null);
                    }}
                  />
                </StackItem>
              </HStack>

              <TextInput
                label="Command"
                size="sm"
                width="100%"
                placeholder="npx or /usr/local/bin/my-agent"
                value={localCommand}
                onChange={(value) => {
                  setLocalCommand(value);
                  setLocalFormError(null);
                  setLocalFormStatus(null);
                }}
              />

              <TextInput
                label="Arguments"
                description="Space-separated CLI arguments passed to the ACP executable."
                size="sm"
                width="100%"
                placeholder="--acp --stdio"
                value={localArgs}
                onChange={(value) => {
                  setLocalArgs(value);
                  setLocalFormError(null);
                  setLocalFormStatus(null);
                }}
              />

              <TextArea
                label="Environment"
                description="Optional KEY=VALUE pairs, one per line."
                size="sm"
                width="100%"
                rows={3}
                placeholder={"OPENAI_API_KEY=...\nMY_FLAG=1"}
                value={localEnv}
                onChange={(value) => {
                  setLocalEnv(value);
                  setLocalFormError(null);
                  setLocalFormStatus(null);
                }}
              />

              {localFormError && (
                <Text type="supporting" color="secondary" className="sk-delegated-task-status-failed" role="alert">
                  {localFormError}
                </Text>
              )}

              {localFormStatus && (
                <Text type="supporting" color="secondary" role="status">
                  {localFormStatus}
                </Text>
              )}

              <HStack justify="end">
                <Button
                  label={isCreatingLocal ? "Adding…" : "Add local harness"}
                  size="sm"
                  variant="primary"
                  isDisabled={isCreatingLocal || !localId.trim() || !localLabel.trim() || !localCommand.trim()}
                  icon={
                    isCreatingLocal ? (
                      <Spinner size="sm" aria-label="Adding local harness" />
                    ) : (
                      <Icon icon={Plus} size="xsm" />
                    )
                  }
                  onClick={() => void handleCreateLocalAgent()}
                />
              </HStack>
            </VStack>
          </Collapsible>
        </Card>
      </VStack>
    </VStack>
  );
}
