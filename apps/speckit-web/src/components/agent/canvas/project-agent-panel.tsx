import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Collapsible } from "@astryxdesign/core/Collapsible";
import { Divider } from "@astryxdesign/core/Divider";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { List, ListItem } from "@astryxdesign/core/List";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Selector } from "@astryxdesign/core/Selector";
import { Switch } from "@astryxdesign/core/Switch";
import { Text } from "@astryxdesign/core/Text";
import { TextArea } from "@astryxdesign/core/TextArea";
import { TextInput } from "@astryxdesign/core/TextInput";
import { VStack } from "@astryxdesign/core/VStack";
import {
  Activity,
  AlertCircle,
  BookOpen,
  CheckCircle2,
  CircleDashed,
  Code2,
  Database,
  Download,
  Globe,
  KeyRound,
  Plus,
  RotateCcw,
  Search,
  Server,
  Settings2,
  SlidersHorizontal,
  Wrench,
} from "lucide-react";
import { useMemo, useState } from "react";
import type { AcpGatewayClient } from "../../../acp/gateway-client";
import type { HarnessUsageSnapshot, SessionSummary } from "../../../acp/types";
import { HarnessLogo } from "../harness-logo";
import { HarnessUsageSection } from "./harness-usage-section";
import { useHarnessUsage } from "./use-harness-usage";
import { type McpDetailTab, McpServerDetailDialog, RegisterMcpDialog } from "./mcp-dialogs";
import {
  countEnabledTools,
  createDefaultProjectAgentConfig,
  filterCatalog,
  findInstalledCatalogServer,
  installCatalogMcp,
  MCP_CATALOG,
  type McpCategory,
  type McpServerConfig,
  type ProjectAgentConfig,
  registerMcpServer,
  removeMcpServer,
  testMcpServerConnection,
  toggleMcpServer,
  toggleMcpServerTool,
  toggleSpeckitTools,
  TOOL_APPROVAL_OPTIONS,
  type ToolApprovalMode,
  updateMcpServer,
} from "./mock-agent-config";

type McpSubView = "installed" | "catalog";

interface ProjectAgentPanelProps {
  projectId: string;
  session: SessionSummary | null;
  gateway?: AcpGatewayClient | null;
  isReadonly: boolean;
  config: ProjectAgentConfig;
  initialMcpView?: McpSubView;
  initialUsageHarness?: string;
  initialUsageSnapshots?: HarnessUsageSnapshot[];
  onConfigChange: (next: ProjectAgentConfig) => void;
}

function categoryIcon(category: McpCategory) {
  switch (category) {
    case "code":
      return Code2;
    case "docs":
      return BookOpen;
    case "data":
      return Database;
    case "browser":
      return Globe;
    case "ops":
      return Activity;
  }
}

function serverStatusIcon(server: McpServerConfig) {
  if (!server.isEnabled || server.status === "disabled") {
    return <Icon icon={CircleDashed} size="sm" color="tertiary" label="Disabled" />;
  }
  if (server.status === "needs-auth") {
    return <Icon icon={KeyRound} size="sm" color="warning" label="Needs auth" />;
  }
  if (server.status === "error") {
    return <Icon icon={AlertCircle} size="sm" color="error" label="Connection error" />;
  }
  return <Icon icon={CheckCircle2} size="sm" color="success" label="Connected" />;
}

function describeServer(server: McpServerConfig): string {
  const parts: string[] = [server.transport];
  if (server.status === "needs-auth") {
    parts.push("Needs auth");
  } else if (!server.isEnabled) {
    parts.push("Disabled");
  } else {
    parts.push(`${countEnabledTools(server)} tools`);
  }
  if (server.isBuiltIn) {
    parts.push("Built-in");
  }
  return parts.join(" · ");
}

/**
 * Per-project agent customization tab: register/install/toggle MCP servers (mocked UI)
 * and tune project-level instructions, tool approval, and skills.
 */
export function ProjectAgentPanel({
  projectId,
  session,
  gateway = null,
  isReadonly,
  config,
  initialMcpView = "installed",
  initialUsageHarness,
  initialUsageSnapshots,
  onConfigChange,
}: ProjectAgentPanelProps) {
  const [mcpView, setMcpView] = useState<McpSubView>(initialMcpView);
  const [catalogQuery, setCatalogQuery] = useState("");
  const [isRegisterOpen, setIsRegisterOpen] = useState(false);
  const [inspector, setInspector] = useState<{ serverId: string; tab: McpDetailTab } | null>(null);
  const usage = useHarnessUsage({ gateway, initialSnapshots: initialUsageSnapshots });

  const openInspector = (serverId: string, tab: McpDetailTab) => setInspector({ serverId, tab });

  const activeServers = config.mcpServers.filter((s) => s.isEnabled && s.status === "connected");
  const activeToolCount = activeServers.reduce((total, s) => total + countEnabledTools(s), 0);
  const inspectingServer = inspector
    ? config.mcpServers.find((s) => s.id === inspector.serverId) ?? null
    : null;

  const catalogEntries = useMemo(() => filterCatalog(MCP_CATALOG, catalogQuery), [catalogQuery]);

  const agentName = session?.agentInfo
    ? `${session.agentInfo.name} ${session.agentInfo.version ?? ""}`.trim()
    : session?.agentLabel ?? "Project agent defaults";

  return (
    <VStack gap={5}>
      <Card variant="muted" padding={3}>
        <VStack gap={2}>
          <HStack justify="between" align="center" gap={2}>
            <HStack gap={2} align="center">
              <HarnessLogo harness={session?.agentId} size="sm" fallbackColor="accent" />
              <Text type="label" maxLines={1}>
                {projectId}
              </Text>
            </HStack>
            <Badge label="Mock UI" variant="info" />
          </HStack>
          <VStack gap={0.5}>
            <Text type="supporting" color="secondary" maxLines={1}>
              {agentName}
            </Text>
            <Text type="supporting" color="secondary">
              {`${activeServers.length} active MCP${activeServers.length === 1 ? "" : "s"} · ${activeToolCount} tools`}
            </Text>
          </VStack>
        </VStack>
      </Card>

      <VStack gap={3}>
        <HStack justify="between" align="center" gap={2}>
          <HStack gap={1.5} align="center">
            <Icon icon={Server} size="xsm" color="secondary" />
            <Text type="label" color="secondary">
              MCP servers
            </Text>
          </HStack>
          <Button
            label="Register"
            size="sm"
            variant="secondary"
            icon={<Icon icon={Plus} size="xsm" />}
            isDisabled={isReadonly}
            onClick={() => setIsRegisterOpen(true)}
          />
        </HStack>

        <SegmentedControl
          label="MCP server view"
          size="sm"
          layout="fill"
          value={mcpView}
          onChange={(v) => setMcpView(v as McpSubView)}
        >
          <SegmentedControlItem value="installed" label={`Installed (${config.mcpServers.length})`} />
          <SegmentedControlItem value="catalog" label={`Install (${MCP_CATALOG.length})`} />
        </SegmentedControl>

        {mcpView === "installed" ? (
          config.mcpServers.length === 0 ? (
            <EmptyState
              isCompact
              headingLevel={3}
              icon={<Icon icon={Server} size="md" color="secondary" />}
              title="No MCP servers yet"
              description="Register a custom server or install one from the catalog for this project."
              actions={
                <HStack gap={2}>
                  <Button
                    label="Browse install"
                    size="sm"
                    variant="secondary"
                    onClick={() => setMcpView("catalog")}
                  />
                  <Button
                    label="Register"
                    size="sm"
                    variant="primary"
                    isDisabled={isReadonly}
                    onClick={() => setIsRegisterOpen(true)}
                  />
                </HStack>
              }
            />
          ) : (
            <List density="compact" edge="outset">
              {config.mcpServers.map((server) => (
                <ListItem
                  key={server.id}
                  itemKey={server.id}
                  label={server.name}
                  description={describeServer(server)}
                  startContent={serverStatusIcon(server)}
                  endContent={
                    <HStack gap={1} align="center">
                      <IconButton
                        label={`View available tools for ${server.name}`}
                        tooltip={`Available tools (${countEnabledTools(server)}/${server.tools.length})`}
                        size="sm"
                        variant="ghost"
                        icon={<Icon icon={Wrench} size="xsm" />}
                        onClick={() => openInspector(server.id, "tools")}
                      />
                      <IconButton
                        label={`View or modify ${server.name} config`}
                        tooltip="View or modify config"
                        size="sm"
                        variant="ghost"
                        icon={<Icon icon={Settings2} size="xsm" />}
                        onClick={() => openInspector(server.id, "config")}
                      />
                      <Switch
                        size="sm"
                        label={`Enable ${server.name}`}
                        isLabelHidden
                        value={server.isEnabled}
                        isDisabled={isReadonly}
                        onChange={(checked) => onConfigChange(toggleMcpServer(config, server.id, checked))}
                      />
                    </HStack>
                  }
                />
              ))}
            </List>
          )
        ) : (
          <VStack gap={3}>
            <TextInput
              label="Search MCP catalog"
              isLabelHidden
              type="search"
              size="sm"
              value={catalogQuery}
              onChange={setCatalogQuery}
              placeholder="Search GitHub, Playwright, Postgres…"
              startIcon={<Icon icon={Search} size="xsm" />}
              hasClear
            />

            {catalogEntries.length === 0 ? (
              <EmptyState
                isCompact
                headingLevel={3}
                icon={<Icon icon={Search} size="md" color="secondary" />}
                title="No matching servers"
                description={`No catalog entry matches "${catalogQuery}".`}
                actions={
                  <Button
                    label="Register custom MCP"
                    size="sm"
                    variant="secondary"
                    icon={<Icon icon={Plus} size="xsm" />}
                    isDisabled={isReadonly}
                    onClick={() => setIsRegisterOpen(true)}
                  />
                }
              />
            ) : (
              <List density="compact" edge="outset">
                {catalogEntries.map((entry) => {
                  const installedServer = findInstalledCatalogServer(config.mcpServers, entry.id);
                  return (
                    <ListItem
                      key={entry.id}
                      itemKey={entry.id}
                      align="first-line"
                      label={entry.name}
                      description={
                        installedServer
                          ? `Installed · ${installedServer.transport} · ${countEnabledTools(installedServer)}/${installedServer.tools.length} tools`
                          : `${entry.transport} · ${entry.description}`
                      }
                      startContent={
                        installedServer ? (
                          <Icon icon={CheckCircle2} size="sm" color="success" label="Installed" />
                        ) : (
                          <Icon icon={categoryIcon(entry.category)} size="sm" color="secondary" />
                        )
                      }
                      endContent={
                        installedServer ? (
                          <HStack gap={1} align="center">
                            <IconButton
                              label={`View available tools for ${installedServer.name}`}
                              tooltip={`Available tools (${countEnabledTools(installedServer)}/${installedServer.tools.length})`}
                              size="sm"
                              variant="ghost"
                              icon={<Icon icon={Wrench} size="xsm" />}
                              onClick={() => openInspector(installedServer.id, "tools")}
                            />
                            <IconButton
                              label={`View or modify ${installedServer.name} config`}
                              tooltip="View or modify config"
                              size="sm"
                              variant="secondary"
                              icon={<Icon icon={Settings2} size="xsm" />}
                              onClick={() => openInspector(installedServer.id, "config")}
                            />
                          </HStack>
                        ) : (
                          <Button
                            label="Install"
                            size="sm"
                            variant="secondary"
                            icon={<Icon icon={Download} size="xsm" />}
                            isDisabled={isReadonly}
                            onClick={() => onConfigChange(installCatalogMcp(config, entry))}
                          />
                        )
                      }
                    />
                  );
                })}
              </List>
            )}
          </VStack>
        )}
      </VStack>

      <Divider />

      <Collapsible
        defaultIsOpen={false}
        trigger={
          <HStack gap={1.5} align="center">
            <Icon icon={SlidersHorizontal} size="xsm" color="secondary" />
            <Text type="label" color="secondary">
              Agent customization
            </Text>
          </HStack>
        }
      >
        <VStack gap={3} paddingBlockStart={3}>
          <Selector
            label="Tool approval"
            size="sm"
            options={TOOL_APPROVAL_OPTIONS.map((opt) => ({
              value: opt.value,
              label: opt.label,
              description: opt.description,
            }))}
            value={config.toolApproval}
            isDisabled={isReadonly}
            onChange={(value) => {
              if (!value) return;
              onConfigChange({ ...config, toolApproval: value as ToolApprovalMode });
            }}
          />

          <Switch
            size="sm"
            label="Built-in Spec Kit tools"
            description="Expose SDD status, feature files, and verification tools."
            value={config.hasSpeckitTools}
            isDisabled={isReadonly}
            onChange={(checked) => onConfigChange(toggleSpeckitTools(config, checked))}
          />

          <TextArea
            label="Project instructions"
            size="sm"
            value={config.customInstructions}
            isDisabled={isReadonly}
            placeholder={`Extra rules or context for agents in ${projectId}…`}
            description="Prepended to prompts for sessions started in this project."
            onChange={(customInstructions) => onConfigChange({ ...config, customInstructions })}
          />
        </VStack>
      </Collapsible>

      <Divider />

      <HarnessUsageSection
        session={session}
        snapshots={usage.snapshots}
        isLoading={usage.isLoading}
        refreshingHarnessId={usage.refreshingHarnessId}
        initialHarness={initialUsageHarness}
        onRefresh={usage.refreshHarness}
      />

      {!isReadonly && (
        <HStack justify="end">
          <Button
            label="Reset agent defaults"
            size="sm"
            variant="ghost"
            icon={<Icon icon={RotateCcw} size="xsm" />}
            onClick={() => {
              onConfigChange(createDefaultProjectAgentConfig(projectId, session?.hasSpeckitTools ?? true));
            }}
          />
        </HStack>
      )}

      <RegisterMcpDialog
        isOpen={isRegisterOpen}
        onOpenChange={setIsRegisterOpen}
        projectId={projectId}
        isReadonly={isReadonly}
        onRegister={(input) => {
          const result = registerMcpServer(config, input);
          if (result.error) return result.error;
          onConfigChange(result.config);
          setMcpView("installed");
          return null;
        }}
      />

      <McpServerDetailDialog
        server={inspectingServer}
        initialTab={inspector?.tab ?? "config"}
        projectId={projectId}
        isReadonly={isReadonly}
        onClose={() => setInspector(null)}
        onToggle={(serverId, isEnabled) => onConfigChange(toggleMcpServer(config, serverId, isEnabled))}
        onUpdate={(serverId, input) => {
          const result = updateMcpServer(config, serverId, input);
          if (result.error) return result.error;
          onConfigChange(result.config);
          return null;
        }}
        onToggleTool={(serverId, toolName, isEnabled) =>
          onConfigChange(toggleMcpServerTool(config, serverId, toolName, isEnabled))
        }
        onTestConnection={(serverId) => onConfigChange(testMcpServerConnection(config, serverId))}
        onRemove={(serverId) => onConfigChange(removeMcpServer(config, serverId))}
      />
    </VStack>
  );
}
