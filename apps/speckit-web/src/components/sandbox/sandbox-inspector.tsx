import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Code } from "@astryxdesign/core/Code";
import { CodeBlock } from "@astryxdesign/core/CodeBlock";
import { Divider } from "@astryxdesign/core/Divider";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { StackItem } from "@astryxdesign/core/Layout";
import { List, ListItem } from "@astryxdesign/core/List";
import { MetadataList, MetadataListItem } from "@astryxdesign/core/MetadataList";
import { Tab, TabList } from "@astryxdesign/core/TabList";
import { Text } from "@astryxdesign/core/Text";
import { TextArea } from "@astryxdesign/core/TextArea";
import { TextInput } from "@astryxdesign/core/TextInput";
import { VStack } from "@astryxdesign/core/VStack";
import { Play, Plus, RefreshCw, Square, Trash2, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { parseCommandLine, parseEnvLines, parseLineList } from "../../sandbox/parsers";
import { formatSandboxError, type SandboxServiceClient } from "../../sandbox/sandbox-client";
import type {
  SandboxExecResult,
  SandboxInfo,
  SandboxInspectInfo,
  SandboxPortMapping,
} from "../../sandbox/types";
import { HarnessLogo, resolveHarnessBrand } from "../agent/harness-logo";
import { SandboxGitPanel } from "./sandbox-git-panel";

interface SandboxInspectorProps {
  client: SandboxServiceClient;
  sandbox: SandboxInfo;
  isReadonly: boolean;
  onStop: (name: string) => void;
  onRemoveStart: (name: string) => void;
  onClose: () => void;
}

type InspectorTab = "git" | "inspect" | "exec" | "ports";

function formatPortSpec(port: SandboxPortMapping): string {
  if (port.hostPort && port.sandboxPort) {
    const hostPart = port.hostIp ? `${port.hostIp}:${port.hostPort}` : String(port.hostPort);
    const protoPart = port.protocol ? `/${port.protocol}` : "";
    return `${hostPart}:${port.sandboxPort}${protoPart}`;
  }
  if (port.sandboxPort) return String(port.sandboxPort);
  return JSON.stringify(port.raw);
}

export function SandboxInspector({
  client,
  sandbox,
  isReadonly,
  onStop,
  onRemoveStart,
  onClose,
}: SandboxInspectorProps) {
  const [tab, setTab] = useState<InspectorTab>("git");
  const [inspectInfo, setInspectInfo] = useState<SandboxInspectInfo | null>(null);
  const [isInspectLoading, setIsInspectLoading] = useState(false);
  const [inspectError, setInspectError] = useState<string | null>(null);

  const [commandText, setCommandText] = useState("");
  const [workdir, setWorkdir] = useState("");
  const [envText, setEnvText] = useState("");
  const [execResult, setExecResult] = useState<SandboxExecResult | null>(null);
  const [execError, setExecError] = useState<string | null>(null);
  const [isExecRunning, setIsExecRunning] = useState(false);

  const [ports, setPorts] = useState<SandboxPortMapping[]>([]);
  const [portSpecInput, setPortSpecInput] = useState("");
  const [isPortsLoading, setIsPortsLoading] = useState(false);
  const [isPortMutating, setIsPortMutating] = useState(false);
  const [portsError, setPortsError] = useState<string | null>(null);

  const loadInspect = useCallback(async () => {
    setIsInspectLoading(true);
    setInspectError(null);
    try {
      const res = await client.inspectSandbox(sandbox.name);
      setInspectInfo(res.sandbox);
    } catch (err) {
      setInspectError(formatSandboxError(err));
    } finally {
      setIsInspectLoading(false);
    }
  }, [client, sandbox.name]);

  const loadPorts = useCallback(async () => {
    setIsPortsLoading(true);
    setPortsError(null);
    try {
      const res = await client.listPorts(sandbox.name);
      setPorts(res.ports);
    } catch (err) {
      setPortsError(formatSandboxError(err));
    } finally {
      setIsPortsLoading(false);
    }
  }, [client, sandbox.name]);

  useEffect(() => {
    setInspectInfo(null);
    setExecResult(null);
    setExecError(null);
    setPorts([]);
    void loadInspect();
    void loadPorts();
  }, [loadInspect, loadPorts]);

  const runExec = async () => {
    const parsedCmd = parseCommandLine(commandText);
    if (parsedCmd.error) {
      setExecError(parsedCmd.error);
      return;
    }
    if (parsedCmd.argv.length === 0) {
      setExecError("Enter a command to run.");
      return;
    }
    const parsedEnv = parseEnvLines(envText);
    if (parsedEnv.error) {
      setExecError(parsedEnv.error);
      return;
    }
    setExecError(null);
    setIsExecRunning(true);
    try {
      const res = await client.execInSandbox(sandbox.name, {
        command: parsedCmd.argv,
        ...(workdir.trim() ? { workdir: workdir.trim() } : {}),
        ...(Object.keys(parsedEnv.env).length > 0 ? { env: parsedEnv.env } : {}),
      });
      setExecResult(res);
    } catch (err) {
      setExecError(formatSandboxError(err));
    } finally {
      setIsExecRunning(false);
    }
  };

  const publishPort = async () => {
    const specs = parseLineList(portSpecInput);
    if (specs.length === 0) return;
    setPortsError(null);
    setIsPortMutating(true);
    try {
      const res = await client.publishPorts(sandbox.name, specs);
      setPorts(res.ports);
      setPortSpecInput("");
    } catch (err) {
      setPortsError(formatSandboxError(err));
    } finally {
      setIsPortMutating(false);
    }
  };

  const unpublishPort = async (spec: string) => {
    setPortsError(null);
    setIsPortMutating(true);
    try {
      await client.unpublishPorts(sandbox.name, [spec]);
      await loadPorts();
    } catch (err) {
      setPortsError(formatSandboxError(err));
    } finally {
      setIsPortMutating(false);
    }
  };

  const isRunning = sandbox.status.toLowerCase() === "running";

  return (
    <VStack gap={4}>
      <HStack justify="between" align="start" gap={2}>
        <VStack gap={1}>
          <Heading level={2} weight="semibold">
            {sandbox.name}
          </Heading>
          <HStack gap={2} align="center">
            <Badge label={sandbox.status} variant={isRunning ? "success" : "neutral"} />
            {sandbox.agent && (
              <HStack gap={1} align="center">
                {resolveHarnessBrand(sandbox.agent) && <HarnessLogo harness={sandbox.agent} size="xsm" />}
                <Text type="supporting" color="secondary">{sandbox.agent}</Text>
              </HStack>
            )}
          </HStack>
        </VStack>
        <IconButton label="Close inspector" tooltip="Close" size="sm" variant="ghost" icon={<Icon icon={X} size="sm" />} onClick={onClose} />
      </HStack>

      <HStack gap={2} wrap="wrap">
        <Button
          label="Stop"
          size="sm"
          variant="secondary"
          icon={<Icon icon={Square} size="xsm" />}
          isDisabled={isReadonly || !isRunning}
          onClick={() => onStop(sandbox.name)}
        />
        <Button
          label="Remove"
          size="sm"
          variant="destructive"
          icon={<Icon icon={Trash2} size="xsm" />}
          isDisabled={isReadonly}
          onClick={() => onRemoveStart(sandbox.name)}
        />
      </HStack>

      <TabList value={tab} onChange={(v) => setTab(v as InspectorTab)} size="sm" hasDivider>
        <Tab value="git" label="Git" />
        <Tab value="inspect" label="Inspect" />
        <Tab value="exec" label="Exec" />
        <Tab value="ports" label={`Ports (${ports.length})`} />
      </TabList>

      {tab === "git" && (
        <SandboxGitPanel client={client} sandbox={sandbox} isReadonly={isReadonly} />
      )}

      {tab === "inspect" && (
        <VStack gap={3}>
          <MetadataList>
            {sandbox.id && (
              <MetadataListItem label="ID">
                <Code color="secondary">{sandbox.id}</Code>
              </MetadataListItem>
            )}
            <MetadataListItem label="Workspaces">
              <Text size="sm">{sandbox.workspaces.length > 0 ? sandbox.workspaces.join(", ") : "None"}</Text>
            </MetadataListItem>
            {sandbox.createdAt && (
              <MetadataListItem label="Created">
                <Text size="sm">{sandbox.createdAt}</Text>
              </MetadataListItem>
            )}
          </MetadataList>

          <Divider />

          <HStack justify="between" align="center">
            <Text weight="semibold">Raw inspection</Text>
            <IconButton
              label="Reload inspect"
              tooltip="Reload"
              size="sm"
              variant="ghost"
              icon={<Icon icon={RefreshCw} size="xsm" />}
              isDisabled={isInspectLoading}
              onClick={() => void loadInspect()}
            />
          </HStack>

          {inspectError && <Banner status="error" title="Inspect failed" description={inspectError} />}

          {inspectInfo ? (
            <CodeBlock
              code={JSON.stringify(inspectInfo.raw, null, 2)}
              language="json"
              size="sm"
              width="100%"
              maxHeight={360}
              hasLanguageLabel={false}
              isWrapped
            />
          ) : (
            <Text color="secondary">{isInspectLoading ? "Loading inspection…" : "No inspection data."}</Text>
          )}
        </VStack>
      )}

      {tab === "exec" && (
        <VStack gap={3}>
          {execError && <Banner status="error" title="Exec error" description={execError} />}

          <TextInput
            label="Command"
            value={commandText}
            onChange={setCommandText}
            placeholder='git status --short'
            isDisabled={isReadonly || isExecRunning}
            onEnter={() => void runExec()}
          />

          <TextInput
            label="Working directory"
            value={workdir}
            onChange={setWorkdir}
            placeholder="/workspace"
            isOptional
            isDisabled={isReadonly || isExecRunning}
          />

          <TextArea
            label="Environment (KEY=VALUE per line)"
            value={envText}
            onChange={setEnvText}
            rows={2}
            placeholder="CI=1"
            isOptional
            isDisabled={isReadonly || isExecRunning}
          />

          <HStack justify="end">
            <Button
              label={isExecRunning ? "Running…" : "Run command"}
              size="sm"
              variant="primary"
              icon={<Icon icon={Play} size="xsm" />}
              isDisabled={isReadonly || isExecRunning || !commandText.trim()}
              onClick={() => void runExec()}
            />
          </HStack>

          {execResult && (
            <VStack gap={2}>
              <HStack gap={2} align="center">
                <Text weight="semibold">Result</Text>
                <Badge
                  label={`exit ${execResult.exitCode}`}
                  variant={execResult.exitCode === 0 ? "success" : "error"}
                />
              </HStack>
              {execResult.stdout && (
                <VStack gap={1}>
                  <Text type="supporting" color="secondary">stdout</Text>
                  <CodeBlock
                    code={execResult.stdout}
                    language="text"
                    size="sm"
                    width="100%"
                    maxHeight={220}
                    hasLanguageLabel={false}
                    isWrapped
                  />
                </VStack>
              )}
              {execResult.stderr && (
                <VStack gap={1}>
                  <Text type="supporting" color="secondary">stderr</Text>
                  <CodeBlock
                    code={execResult.stderr}
                    language="text"
                    size="sm"
                    width="100%"
                    maxHeight={220}
                    hasLanguageLabel={false}
                    isWrapped
                  />
                </VStack>
              )}
              {!execResult.stdout && !execResult.stderr && (
                <Text type="supporting" color="secondary">Command completed with no output.</Text>
              )}
            </VStack>
          )}
        </VStack>
      )}

      {tab === "ports" && (
        <VStack gap={3}>
          {portsError && <Banner status="error" title="Ports error" description={portsError} />}

          <HStack gap={2} align="end">
            <StackItem size="fill">
              <TextInput
                label="Publish port"
                size="sm"
                value={portSpecInput}
                onChange={setPortSpecInput}
                placeholder="8080:8080"
                isDisabled={isReadonly || isPortMutating}
                onEnter={() => void publishPort()}
              />
            </StackItem>
            <Button
              label="Publish"
              size="sm"
              variant="primary"
              icon={<Icon icon={Plus} size="xsm" />}
              isDisabled={isReadonly || isPortMutating || !portSpecInput.trim()}
              onClick={() => void publishPort()}
            />
          </HStack>

          <HStack justify="between" align="center">
            <Text weight="semibold">Published ports</Text>
            <IconButton
              label="Refresh ports"
              tooltip="Refresh"
              size="sm"
              variant="ghost"
              icon={<Icon icon={RefreshCw} size="xsm" />}
              isDisabled={isPortsLoading}
              onClick={() => void loadPorts()}
            />
          </HStack>

          {ports.length === 0 ? (
            <EmptyState
              title="No published ports"
              description="Publish a host:sandbox port mapping to expose a service running inside this sandbox."
              isCompact
            />
          ) : (
            <List density="compact" hasDividers>
              {ports.map((port, idx) => {
                const spec = formatPortSpec(port);
                return (
                  <ListItem
                    key={`${spec}-${idx}`}
                    label={spec}
                    description={port.url}
                    endContent={
                      <IconButton
                        label={`Unpublish ${spec}`}
                        tooltip="Unpublish port"
                        size="sm"
                        variant="ghost"
                        icon={<Icon icon={Trash2} size="xsm" />}
                        isDisabled={isReadonly || isPortMutating}
                        onClick={() => void unpublishPort(spec)}
                      />
                    }
                  />
                );
              })}
            </List>
          )}
        </VStack>
      )}
    </VStack>
  );
}
