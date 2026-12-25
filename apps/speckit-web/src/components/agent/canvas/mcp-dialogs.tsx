import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Code } from "@astryxdesign/core/Code";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { Divider } from "@astryxdesign/core/Divider";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { Layout, LayoutContent, LayoutFooter } from "@astryxdesign/core/Layout";
import { List, ListItem } from "@astryxdesign/core/List";
import { MetadataList, MetadataListItem } from "@astryxdesign/core/MetadataList";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Switch } from "@astryxdesign/core/Switch";
import { Tab, TabList } from "@astryxdesign/core/TabList";
import { Text } from "@astryxdesign/core/Text";
import { TextArea } from "@astryxdesign/core/TextArea";
import { TextInput } from "@astryxdesign/core/TextInput";
import { VStack } from "@astryxdesign/core/VStack";
import { Activity, Plus, Save, Search, SlidersHorizontal, Trash2, Wrench } from "lucide-react";
import { useEffect, useState } from "react";
import {
  countEnabledTools,
  describeMcpTool,
  formatMcpEndpoint,
  type McpConnectionStatus,
  type McpServerConfig,
  type McpTransport,
  type RegisterMcpInput,
  type UpdateMcpInput,
} from "./mock-agent-config";

export type McpDetailTab = "config" | "tools";

const STATUS_BADGE: Record<McpConnectionStatus, { label: string; variant: "success" | "neutral" | "warning" | "error" }> = {
  connected: { label: "Connected", variant: "success" },
  disabled: { label: "Disabled", variant: "neutral" },
  "needs-auth": { label: "Needs auth", variant: "warning" },
  error: { label: "Error", variant: "error" },
};

interface RegisterMcpDialogProps {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  projectId: string;
  isReadonly: boolean;
  onRegister: (input: RegisterMcpInput) => string | null;
}

/** Register a custom per-project MCP server (mock UI state). */
export function RegisterMcpDialog({
  isOpen,
  onOpenChange,
  projectId,
  isReadonly,
  onRegister,
}: RegisterMcpDialogProps) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [transport, setTransport] = useState<McpTransport>("stdio");
  const [command, setCommand] = useState("npx");
  const [argsText, setArgsText] = useState("");
  const [url, setUrl] = useState("");
  const [envKeysText, setEnvKeysText] = useState("");
  const [isEnabled, setIsEnabled] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const reset = () => {
    setName("");
    setDescription("");
    setTransport("stdio");
    setCommand("npx");
    setArgsText("");
    setUrl("");
    setEnvKeysText("");
    setIsEnabled(true);
    setError(null);
  };

  const handleOpenChange = (next: boolean) => {
    if (!next) reset();
    onOpenChange(next);
  };

  const submit = () => {
    const validationError = onRegister({
      name,
      description,
      transport,
      command,
      argsText,
      url,
      envKeysText,
      isEnabled,
    });
    if (validationError) {
      setError(validationError);
      return;
    }
    reset();
    onOpenChange(false);
  };

  const canSubmit =
    !isReadonly &&
    name.trim().length > 0 &&
    (transport === "stdio" ? command.trim().length > 0 : url.trim().length > 0);

  return (
    <Dialog isOpen={isOpen} onOpenChange={handleOpenChange} width={520} padding={5} purpose="form">
      <Layout
        defaultHasDividers
        header={
          <DialogHeader
            title="Register MCP server"
            subtitle={`Add a custom MCP server to ${projectId} (local preview — not persisted to backend yet).`}
            onOpenChange={handleOpenChange}
          />
        }
        content={
          <LayoutContent>
            <VStack gap={4}>
              {error && (
                <Banner status="error" title="Could not register server" description={error} isDismissable onDismiss={() => setError(null)} />
              )}

              <TextInput
                label="Server name"
                value={name}
                onChange={(v) => {
                  setName(v);
                  if (error) setError(null);
                }}
                placeholder="linear-mcp"
                isRequired
                onEnter={submit}
              />

              <TextInput
                label="Description"
                value={description}
                onChange={setDescription}
                placeholder="What tools or resources this server exposes"
                isOptional
              />

              <VStack gap={1.5}>
                <Text type="label">Transport</Text>
                <SegmentedControl
                  label="MCP transport"
                  size="sm"
                  layout="fill"
                  value={transport}
                  onChange={(v) => setTransport(v as McpTransport)}
                >
                  <SegmentedControlItem value="stdio" label="stdio (local)" />
                  <SegmentedControlItem value="http" label="Streamable HTTP" />
                  <SegmentedControlItem value="sse" label="SSE" />
                </SegmentedControl>
              </VStack>

              {transport === "stdio" ? (
                <VStack gap={3}>
                  <TextInput
                    label="Command"
                    value={command}
                    onChange={setCommand}
                    placeholder="npx"
                    description="Executable to spawn inside the project environment."
                    isRequired
                  />
                  <TextInput
                    label="Arguments"
                    value={argsText}
                    onChange={setArgsText}
                    placeholder="-y @modelcontextprotocol/server-memory"
                    isOptional
                  />
                </VStack>
              ) : (
                <TextInput
                  label="Endpoint URL"
                  type="url"
                  value={url}
                  onChange={setUrl}
                  placeholder={transport === "sse" ? "https://mcp.example.com/sse" : "https://mcp.example.com/mcp"}
                  isRequired
                />
              )}

              <TextArea
                label="Required environment variable names"
                value={envKeysText}
                onChange={setEnvKeysText}
                placeholder={"API_TOKEN\nWORKSPACE_ID"}
                description="One variable name per line. Do not paste real secrets into this preview UI."
                isOptional
              />

              <Switch label="Enable for agent sessions in this project" value={isEnabled} onChange={setIsEnabled} />
            </VStack>
          </LayoutContent>
        }
        footer={
          <LayoutFooter>
            <HStack gap={2} justify="end">
              <Button label="Cancel" variant="ghost" onClick={() => handleOpenChange(false)} />
              <Button
                label="Register server"
                variant="primary"
                icon={<Icon icon={Plus} size="xsm" />}
                isDisabled={!canSubmit}
                onClick={submit}
              />
            </HStack>
          </LayoutFooter>
        }
      />
    </Dialog>
  );
}

interface McpServerDetailDialogProps {
  server: McpServerConfig | null;
  initialTab?: McpDetailTab;
  projectId: string;
  isReadonly: boolean;
  onClose: () => void;
  onToggle: (serverId: string, isEnabled: boolean) => void;
  onUpdate: (serverId: string, input: UpdateMcpInput) => string | null;
  onToggleTool: (serverId: string, toolName: string, isEnabled: boolean) => void;
  onTestConnection: (serverId: string) => void;
  onRemove: (serverId: string) => void;
}

/** View/modify an installed MCP server's configuration and browse/toggle its available tools. */
export function McpServerDetailDialog({
  server,
  initialTab = "config",
  projectId,
  isReadonly,
  onClose,
  onToggle,
  onUpdate,
  onToggleTool,
  onTestConnection,
  onRemove,
}: McpServerDetailDialogProps) {
  const [activeTab, setActiveTab] = useState<McpDetailTab>(initialTab);
  const [name, setName] = useState(server?.name ?? "");
  const [description, setDescription] = useState(server?.description ?? "");
  const [transport, setTransport] = useState<McpTransport>(server?.transport ?? "stdio");
  const [command, setCommand] = useState(server?.command ?? "");
  const [argsText, setArgsText] = useState((server?.args ?? []).join(" "));
  const [url, setUrl] = useState(server?.url ?? "");
  const [envKeysText, setEnvKeysText] = useState((server?.envKeys ?? []).join("\n"));
  const [isEnabled, setIsEnabled] = useState(server?.isEnabled ?? true);
  const [toolQuery, setToolQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSaved, setIsSaved] = useState(false);
  const [testedServerId, setTestedServerId] = useState<string | null>(null);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab, server?.id]);

  useEffect(() => {
    if (!server) return;
    setName(server.name);
    setDescription(server.description);
    setTransport(server.transport);
    setCommand(server.command ?? "");
    setArgsText((server.args ?? []).join(" "));
    setUrl(server.url ?? "");
    setEnvKeysText(server.envKeys.join("\n"));
    setIsEnabled(server.isEnabled);
    setToolQuery("");
    setError(null);
    setIsSaved(false);
  }, [server?.id, server?.isEnabled, server?.name, server?.description, server?.transport, server?.command, server?.url]);

  const badge = server ? STATUS_BADGE[server.status] : STATUS_BADGE.disabled;
  const endpoint = server ? formatMcpEndpoint(server) : "";
  const canEditConfig = Boolean(server && !server.isBuiltIn && !isReadonly);

  const isDirty = Boolean(
    server &&
      !server.isBuiltIn &&
      (name !== server.name ||
        description !== server.description ||
        transport !== server.transport ||
        (transport === "stdio"
          ? command !== (server.command ?? "") || argsText !== (server.args ?? []).join(" ")
          : url !== (server.url ?? "")) ||
        envKeysText !== server.envKeys.join("\n") ||
        isEnabled !== server.isEnabled),
  );

  const enabledToolCount = server ? countEnabledTools(server) : 0;
  const disabledToolsSet = new Set(server?.disabledTools ?? []);
  const filteredTools = (server?.tools ?? []).filter((tool) => {
    const q = toolQuery.trim().toLowerCase();
    if (!q) return true;
    return tool.toLowerCase().includes(q) || describeMcpTool(tool).toLowerCase().includes(q);
  });

  const handleOpenChange = (isOpen: boolean) => {
    if (!isOpen) {
      setTestedServerId(null);
      setError(null);
      setIsSaved(false);
      onClose();
    }
  };

  const handleSave = () => {
    if (!server) return;
    const validationError = onUpdate(server.id, {
      name,
      description,
      transport,
      command,
      argsText,
      url,
      envKeysText,
      isEnabled,
    });
    if (validationError) {
      setError(validationError);
      setIsSaved(false);
      return;
    }
    setError(null);
    setIsSaved(true);
  };

  return (
    <Dialog isOpen={server !== null} onOpenChange={handleOpenChange} width={560} padding={5} purpose="form">
      <Layout
        defaultHasDividers
        header={
          <VStack gap={2}>
            <DialogHeader
              title={server?.name ?? "MCP server"}
              subtitle={server?.description ?? `Configured for ${projectId}`}
              endContent={server ? <Badge label={badge.label} variant={badge.variant} /> : undefined}
              hasDivider={false}
              onOpenChange={handleOpenChange}
            />
            {server && (
              <TabList
                value={activeTab}
                onChange={(v) => setActiveTab(v as McpDetailTab)}
                size="sm"
                layout="fill"
              >
                <Tab value="config" label="Config" icon={<Icon icon={SlidersHorizontal} size="xsm" />} />
                <Tab
                  value="tools"
                  label="Available tools"
                  icon={<Icon icon={Wrench} size="xsm" />}
                  endContent={<Badge label={`${enabledToolCount}/${server.tools.length}`} variant="neutral" />}
                />
              </TabList>
            )}
          </VStack>
        }
        content={
          <LayoutContent>
            {server && activeTab === "config" && (
              <VStack gap={4}>
                {error && (
                  <Banner status="error" title="Could not save config" description={error} isDismissable onDismiss={() => setError(null)} />
                )}

                {isSaved && !isDirty && (
                  <Banner
                    status="success"
                    title="Configuration updated"
                    description={`Saved local preview config for ${projectId}.`}
                    isDismissable
                    onDismiss={() => setIsSaved(false)}
                  />
                )}

                {server.status === "needs-auth" && (
                  <Banner
                    status="warning"
                    title="Environment credentials required"
                    description={`Configure ${server.envKeys.join(", ") || "required credentials"} in your project environment before enabling this server.`}
                  />
                )}

                {testedServerId === server.id && server.status === "connected" && (
                  <Banner
                    status="success"
                    title="Mock connection healthy"
                    description={`Handshake succeeded in ${server.latencyMs ?? 48}ms · ${enabledToolCount} of ${server.tools.length} tools active.`}
                    isDismissable
                    onDismiss={() => setTestedServerId(null)}
                  />
                )}

                <Switch
                  label="Enabled for this project"
                  description={`Expose ${server.name} tools to agent sessions in ${projectId}.`}
                  value={isEnabled}
                  isDisabled={isReadonly}
                  onChange={(checked) => {
                    setIsEnabled(checked);
                    if (server.isBuiltIn) {
                      onToggle(server.id, checked);
                    }
                  }}
                />

                <Divider />

                {server.isBuiltIn ? (
                  <VStack gap={3}>
                    <MetadataList>
                      <MetadataListItem label="Scope">
                        <Text size="sm">Built-in (Spec Kit)</Text>
                      </MetadataListItem>
                      <MetadataListItem label="Transport">
                        <Code color="secondary">{server.transport}</Code>
                      </MetadataListItem>
                      <MetadataListItem label="Endpoint">
                        <Code color="secondary">{endpoint || "—"}</Code>
                      </MetadataListItem>
                      {server.latencyMs !== undefined && server.status === "connected" && (
                        <MetadataListItem label="Latency">
                          <Text size="sm">{`${server.latencyMs}ms (mock)`}</Text>
                        </MetadataListItem>
                      )}
                    </MetadataList>
                    <Text type="supporting" color="secondary">
                      Built-in Spec Kit server settings are managed automatically; you can still toggle it or individual tools.
                    </Text>
                  </VStack>
                ) : (
                  <VStack gap={3}>
                    <TextInput
                      label="Server name"
                      size="sm"
                      value={name}
                      isDisabled={!canEditConfig}
                      isRequired
                      onChange={(v) => {
                        setName(v);
                        if (error) setError(null);
                      }}
                    />

                    <TextInput
                      label="Description"
                      size="sm"
                      value={description}
                      isDisabled={!canEditConfig}
                      isOptional
                      onChange={setDescription}
                    />

                    <VStack gap={1.5}>
                      <Text type="label">Transport</Text>
                      <SegmentedControl
                        label="MCP transport"
                        size="sm"
                        layout="fill"
                        isDisabled={!canEditConfig}
                        value={transport}
                        onChange={(v) => setTransport(v as McpTransport)}
                      >
                        <SegmentedControlItem value="stdio" label="stdio (local)" />
                        <SegmentedControlItem value="http" label="Streamable HTTP" />
                        <SegmentedControlItem value="sse" label="SSE" />
                      </SegmentedControl>
                    </VStack>

                    {transport === "stdio" ? (
                      <VStack gap={3}>
                        <TextInput
                          label="Command"
                          size="sm"
                          value={command}
                          isDisabled={!canEditConfig}
                          isRequired
                          onChange={setCommand}
                        />
                        <TextInput
                          label="Arguments"
                          size="sm"
                          value={argsText}
                          isDisabled={!canEditConfig}
                          isOptional
                          onChange={setArgsText}
                        />
                      </VStack>
                    ) : (
                      <TextInput
                        label="Endpoint URL"
                        type="url"
                        size="sm"
                        value={url}
                        isDisabled={!canEditConfig}
                        isRequired
                        onChange={setUrl}
                      />
                    )}

                    <TextArea
                      label="Environment variable names"
                      size="sm"
                      value={envKeysText}
                      isDisabled={!canEditConfig}
                      placeholder={"API_TOKEN\nWORKSPACE_ID"}
                      description="One variable name per line (keys only — never store secrets here)."
                      isOptional
                      onChange={setEnvKeysText}
                    />
                  </VStack>
                )}
              </VStack>
            )}

            {server && activeTab === "tools" && (
              <VStack gap={3}>
                <HStack justify="between" align="center" gap={2}>
                  <Text type="supporting" color="secondary">
                    {`${enabledToolCount} of ${server.tools.length} tools enabled for ${projectId}`}
                  </Text>
                  <Code color="secondary">{server.transport}</Code>
                </HStack>

                {server.tools.length > 4 && (
                  <TextInput
                    label="Filter available tools"
                    isLabelHidden
                    type="search"
                    size="sm"
                    value={toolQuery}
                    onChange={setToolQuery}
                    placeholder="Filter tools by name or description…"
                    startIcon={<Icon icon={Search} size="xsm" />}
                    hasClear
                  />
                )}

                {filteredTools.length === 0 ? (
                  <EmptyState
                    isCompact
                    headingLevel={3}
                    icon={<Icon icon={Wrench} size="md" color="secondary" />}
                    title="No matching tools"
                    description={
                      toolQuery.trim()
                        ? `No tool on ${server.name} matches "${toolQuery}".`
                        : `${server.name} does not advertise any tools yet.`
                    }
                  />
                ) : (
                  <List density="compact" edge="outset" hasDividers>
                    {filteredTools.map((tool) => {
                      const isToolEnabled = !disabledToolsSet.has(tool);
                      return (
                        <ListItem
                          key={tool}
                          itemKey={tool}
                          align="first-line"
                          startContent={
                            <Icon
                              icon={Wrench}
                              size="xsm"
                              color={isToolEnabled ? "accent" : "tertiary"}
                            />
                          }
                          label={<Code>{tool}</Code>}
                          description={describeMcpTool(tool)}
                          endContent={
                            <Switch
                              size="sm"
                              label={`Enable tool ${tool}`}
                              isLabelHidden
                              value={isToolEnabled}
                              isDisabled={isReadonly}
                              onChange={(checked) => onToggleTool(server.id, tool, checked)}
                            />
                          }
                        />
                      );
                    })}
                  </List>
                )}
              </VStack>
            )}
          </LayoutContent>
        }
        footer={
          <LayoutFooter>
            <HStack justify="between" align="center" gap={2}>
              {server && !server.isBuiltIn ? (
                <Button
                  label="Remove"
                  variant="destructive"
                  size="sm"
                  icon={<Icon icon={Trash2} size="xsm" />}
                  isDisabled={isReadonly}
                  onClick={() => {
                    onRemove(server.id);
                    handleOpenChange(false);
                  }}
                />
              ) : (
                <Text type="supporting" color="secondary">
                  Built-in server
                </Text>
              )}
              <HStack gap={2}>
                {server && (
                  <Button
                    label="Test connection"
                    variant="secondary"
                    size="sm"
                    icon={<Icon icon={Activity} size="xsm" />}
                    isDisabled={isReadonly}
                    onClick={() => {
                      onTestConnection(server.id);
                      setTestedServerId(server.id);
                    }}
                  />
                )}
                {activeTab === "config" && canEditConfig && isDirty ? (
                  <Button
                    label="Save changes"
                    variant="primary"
                    size="sm"
                    icon={<Icon icon={Save} size="xsm" />}
                    onClick={handleSave}
                  />
                ) : (
                  <Button label="Done" variant="primary" size="sm" onClick={() => handleOpenChange(false)} />
                )}
              </HStack>
            </HStack>
          </LayoutFooter>
        }
      />
    </Dialog>
  );
}
