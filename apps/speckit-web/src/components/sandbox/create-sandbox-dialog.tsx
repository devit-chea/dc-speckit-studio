import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Code } from "@astryxdesign/core/Code";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { HStack } from "@astryxdesign/core/HStack";
import { Layout, LayoutContent, LayoutFooter } from "@astryxdesign/core/Layout";
import { Selector } from "@astryxdesign/core/Selector";
import { Text } from "@astryxdesign/core/Text";
import { TextArea } from "@astryxdesign/core/TextArea";
import { TextInput } from "@astryxdesign/core/TextInput";
import { VStack } from "@astryxdesign/core/VStack";
import type { ProjectInfo } from "@speckit-studio/client/browser";
import { useEffect, useState } from "react";
import { parseEnvLines, parseLineList, validateSandboxName } from "../../sandbox/parsers";
import { formatSandboxError, type SandboxServiceClient } from "../../sandbox/sandbox-client";
import type { SandboxHarnessInfo, SandboxWorkspaceMode } from "../../sandbox/types";
import { HarnessLogo, resolveHarnessBrand } from "../agent/harness-logo";

interface CreateSandboxDialogProps {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  client: SandboxServiceClient;
  harnesses: SandboxHarnessInfo[];
  projects: ProjectInfo[];
  onCreated: (name: string) => void;
}

const CUSTOM_KIT_VALUE = "__custom__";

const WORKSPACE_MODE_OPTIONS: { value: SandboxWorkspaceMode; label: string; description: string }[] = [
  {
    value: "clone",
    label: "Clone (--clone, isolated copy)",
    description: "Private git clone inside the sandbox; host mounted read-only; export branches via sandbox-<name> remote",
  },
  {
    value: "direct",
    label: "Direct (shared host folder)",
    description: "Mounts host folder read-write; edits appear immediately on your host working tree",
  },
  {
    value: "mountless",
    label: "Mountless (no host mount)",
    description: "No host folder attached; clone repositories inside the sandbox and push directly to a git remote",
  },
];

export function CreateSandboxDialog({
  isOpen,
  onOpenChange,
  client,
  harnesses,
  projects,
  onCreated,
}: CreateSandboxDialogProps) {
  const [name, setName] = useState("");
  const [selectedKit, setSelectedKit] = useState<string>(harnesses[0]?.kit ?? CUSTOM_KIT_VALUE);
  const [customKit, setCustomKit] = useState("");
  const [workspaceMode, setWorkspaceMode] = useState<SandboxWorkspaceMode>("clone");
  const [workspacesText, setWorkspacesText] = useState("");
  const [denyNetworkText, setDenyNetworkText] = useState("");
  const [kitMixinsText, setKitMixinsText] = useState("");
  const [envText, setEnvText] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setName("");
    setSelectedKit(harnesses[0]?.kit ?? CUSTOM_KIT_VALUE);
    setCustomKit("");
    setWorkspaceMode(projects.length > 0 ? "clone" : "mountless");
    setWorkspacesText(projects[0]?.path ?? "");
    setDenyNetworkText("");
    setKitMixinsText("");
    setEnvText("");
    setError(null);
  }, [isOpen, harnesses, projects]);

  const kitOptions = [
    ...harnesses.map((h) => {
      const brand = resolveHarnessBrand(h.id) ?? resolveHarnessBrand(h.kit);
      return {
        value: h.kit,
        label: `${h.id} (${h.kit})`,
        description: h.description,
        ...(brand ? { icon: <HarnessLogo harness={brand} size="xsm" /> } : {}),
      };
    }),
    { value: CUSTOM_KIT_VALUE, label: "Custom kit…", description: "Specify a custom sbx kit identifier" },
  ];

  const selectedHarness = harnesses.find((h) => h.kit === selectedKit);
  const selectedKitBrand =
    selectedKit === CUSTOM_KIT_VALUE
      ? null
      : (resolveHarnessBrand(selectedHarness?.id) ?? resolveHarnessBrand(selectedKit));

  const effectiveKit = selectedKit === CUSTOM_KIT_VALUE ? customKit.trim() : selectedKit;

  const addProjectPath = (projectId: string | null) => {
    if (!projectId) return;
    const match = projects.find((p) => p.id === projectId);
    if (!match) return;
    const existing = parseLineList(workspacesText);
    if (!existing.includes(match.path)) {
      setWorkspacesText([...existing, match.path].join("\n"));
    }
  };

  const submit = async () => {
    const nameErr = validateSandboxName(name);
    if (nameErr) {
      setError(nameErr);
      return;
    }
    if (!effectiveKit) {
      setError("A kit identifier is required.");
      return;
    }
    const workspaces = workspaceMode === "mountless" ? [] : parseLineList(workspacesText);
    if (workspaceMode !== "mountless" && workspaces.length === 0) {
      setError("At least one workspace path is required for direct or clone mode.");
      return;
    }
    const parsedEnv = parseEnvLines(envText);
    if (parsedEnv.error) {
      setError(parsedEnv.error);
      return;
    }
    const denyNetwork = parseLineList(denyNetworkText);
    const kitMixins = parseLineList(kitMixinsText);

    setError(null);
    setIsSubmitting(true);
    try {
      await client.createSandbox({
        name: name.trim(),
        kit: effectiveKit,
        workspaces,
        clone: workspaceMode === "clone",
        ...(denyNetwork.length > 0 ? { denyNetwork } : {}),
        ...(kitMixins.length > 0 ? { kitMixins } : {}),
        ...(Object.keys(parsedEnv.env).length > 0 ? { env: parsedEnv.env } : {}),
      });
      onCreated(name.trim());
      onOpenChange(false);
    } catch (err) {
      setError(formatSandboxError(err));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog isOpen={isOpen} onOpenChange={onOpenChange} width={580} padding={5} purpose="form">
      <Layout
        defaultHasDividers
        header={
          <DialogHeader
            title="Create sandbox"
            subtitle="Choose a Git workspace strategy (Clone, Direct, or Mountless) for your Docker microVM sandbox."
            onOpenChange={onOpenChange}
          />
        }
        content={
          <LayoutContent>
            <VStack gap={4}>
              {error && <Banner status="error" title="Could not create sandbox" description={error} />}

              <TextInput
                label="Sandbox name"
                value={name}
                onChange={setName}
                placeholder="my-feature-sandbox"
                isRequired
                isDisabled={isSubmitting}
              />

              <Selector
                label="Kit"
                value={selectedKit}
                startIcon={selectedKitBrand ? <HarnessLogo harness={selectedKitBrand} size="xsm" /> : undefined}
                options={kitOptions}
                isRequired
                isDisabled={isSubmitting}
                onChange={(v) => v && setSelectedKit(v)}
              />

              {selectedKit === CUSTOM_KIT_VALUE && (
                <TextInput
                  label="Custom kit identifier"
                  value={customKit}
                  onChange={setCustomKit}
                  placeholder="claude-code"
                  isRequired
                  isDisabled={isSubmitting}
                />
              )}

              <Selector
                label="Git workspace strategy"
                value={workspaceMode}
                options={WORKSPACE_MODE_OPTIONS}
                isRequired
                isDisabled={isSubmitting}
                onChange={(v) => {
                  if (v === "direct" || v === "clone" || v === "mountless") setWorkspaceMode(v);
                }}
              />

              {workspaceMode === "clone" && (
                <Text type="supporting" color="secondary">
                  Docker will configure a <Code>sandbox-{name.trim() || "<name>"}</Code> remote on your host repository. Review diffs and export branches in the Git tab before removing the sandbox.
                </Text>
              )}

              {workspaceMode === "direct" && (
                <Text type="supporting" color="secondary">
                  Tip: Mounting a host Git worktree only exposes its directory (not the parent <Code>.git</Code>), so git commands inside the sandbox won&apos;t resolve. Use Clone mode or create worktrees inside the sandbox for branch isolation.
                </Text>
              )}

              {workspaceMode !== "mountless" && (
                <>
                  {projects.length > 0 && (
                    <Selector
                      label="Add registered project path"
                      placeholder="Pick a project to append its path…"
                      value={undefined}
                      options={projects.map((p) => ({ value: p.id, label: p.id, description: p.path }))}
                      isDisabled={isSubmitting}
                      onChange={addProjectPath}
                    />
                  )}

                  <TextArea
                    label="Workspaces (one host path per line)"
                    value={workspacesText}
                    onChange={setWorkspacesText}
                    rows={3}
                    placeholder="/Users/you/project"
                    isRequired
                    isDisabled={isSubmitting}
                  />
                </>
              )}

              <TextArea
                label="Denied outbound hosts (optional, one per line)"
                value={denyNetworkText}
                onChange={setDenyNetworkText}
                rows={2}
                placeholder={"example.com\n*.untrusted.org:443"}
                isOptional
                isDisabled={isSubmitting}
              />

              <TextArea
                label="Kit mixins (optional, one per line)"
                value={kitMixinsText}
                onChange={setKitMixinsText}
                rows={2}
                placeholder="node-22"
                isOptional
                isDisabled={isSubmitting}
              />

              <TextArea
                label="Environment variables (optional, KEY=VALUE per line)"
                value={envText}
                onChange={setEnvText}
                rows={2}
                placeholder="NODE_ENV=development"
                isOptional
                isDisabled={isSubmitting}
              />
            </VStack>
          </LayoutContent>
        }
        footer={
          <LayoutFooter>
            <HStack gap={2} justify="end">
              <Button label="Cancel" variant="ghost" isDisabled={isSubmitting} onClick={() => onOpenChange(false)} />
              <Button
                label={isSubmitting ? "Creating…" : "Create sandbox"}
                variant="primary"
                isDisabled={isSubmitting}
                onClick={() => void submit()}
              />
            </HStack>
          </LayoutFooter>
        }
      />
    </Dialog>
  );
}
