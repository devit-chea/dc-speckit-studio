import { Theme } from "@astryxdesign/core/theme";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { AcpGatewayClient } from "../../acp/gateway-client";
import type { AcpRegistrySearchEntry, AgentListing } from "../../acp/types";
import { defaultThemeSlug, themes } from "../../astryx-themes";
import { HarnessesPanel, type HarnessesPanelProps, parseArgsInput, parseEnvLines } from "./harnesses-panel";

function renderHarnessesPanel(overrides: Partial<HarnessesPanelProps> = {}): string {
  const noop = () => {};
  return renderToStaticMarkup(
    <Theme theme={themes[defaultThemeSlug]}>
      <HarnessesPanel isOpen onOpenConnection={noop} {...overrides} />
    </Theme>,
  );
}

describe("HarnessesPanel", () => {
  it("should render disconnected EmptyState with Open Connection settings action when gateway is null", () => {
    const html = renderHarnessesPanel({ gateway: null });

    expect(html).toContain("Agent gateway disconnected");
    expect(html).toContain("Open Connection settings");
    expect(html).not.toContain("Configured harnesses");
    expect(html).not.toContain("Install from ACP Registry");
  });

  it("should render built-in enabled/disabled, registry with Uninstall + iconUrl, and local configured harnesses", () => {
    const fakeGateway = {} as AcpGatewayClient;
    const initialAgents: AgentListing[] = [
      {
        id: "claude",
        label: "Claude Code",
        description: "Anthropic Claude Code CLI",
        command: "claude-agent-acp",
        isAvailable: true,
        source: "builtin",
        enabled: true,
        canUninstall: false,
      },
      {
        id: "opencode",
        label: "OpenCode",
        description: "OpenCode ACP harness",
        command: "opencode",
        args: ["acp"],
        isAvailable: true,
        source: "builtin",
        enabled: false,
        canUninstall: false,
      },
      {
        id: "goose",
        label: "Goose",
        description: "Block Goose ACP agent",
        command: "goose",
        args: ["acp"],
        isAvailable: true,
        source: "registry",
        enabled: true,
        canUninstall: true,
        registryAgentId: "goose",
        iconUrl: "https://cdn.example.com/goose.svg",
        installedVersion: "1.4.2",
      },
      {
        id: "custom-local",
        label: "My Local ACP",
        description: "Local dev command",
        command: "/usr/local/bin/my-acp",
        args: ["--stdio", "--fast"],
        isAvailable: false,
        source: "local",
        enabled: true,
        canUninstall: true,
      },
    ];

    const html = renderHarnessesPanel({
      gateway: fakeGateway,
      initialAgents,
      initialRegistryEntries: [],
    });

    expect(html).toContain("Configured harnesses");
    expect(html).toContain("Claude Code");
    expect(html).toContain("Built-in");
    expect(html).toContain("Available");
    expect(html).toContain("OpenCode");
    expect(html).toContain("Disabled");
    expect(html).toContain("Goose");
    expect(html).toContain("Registry");
    expect(html).toContain("v1.4.2");
    expect(html).toContain('src="https://cdn.example.com/goose.svg"');
    expect(html).toContain('aria-label="Uninstall Goose"');
    expect(html).toContain("My Local ACP");
    expect(html).toContain("Local");
    expect(html).toContain("Not found");
    expect(html).toContain("/usr/local/bin/my-acp --stdio --fast");
    expect(html).toContain('aria-label="Uninstall My Local ACP"');
    expect(html).not.toContain('aria-label="Uninstall Claude Code"');
    expect(html).not.toContain('aria-label="Uninstall OpenCode"');
    expect(html).toContain("Add Local ACP Command");
  });

  it("should render ACP Registry entries with compatible Install button, Installed badge, and Unsupported OS notice", () => {
    const fakeGateway = {} as AcpGatewayClient;
    const initialRegistryEntries: AcpRegistrySearchEntry[] = [
      {
        id: "codex-acp",
        name: "Codex ACP",
        version: "0.9.1",
        description: "OpenAI Codex adapter for ACP.",
        iconUrl: "https://cdn.example.com/codex.png",
        website: "https://example.com/codex-docs",
        repository: "https://github.com/example/codex-acp",
        authors: ["Example"],
        distributions: ["npx"],
        preferredDistribution: "npx",
        compatible: true,
        installed: false,
        installedAgentId: null,
        installedVersion: null,
        updateAvailable: false,
        enabled: false,
      },
      {
        id: "goose",
        name: "Goose",
        version: "1.4.2",
        description: "Open source AI developer agent.",
        iconUrl: "https://cdn.example.com/goose.svg",
        website: null,
        repository: "https://github.com/block/goose",
        authors: ["Block"],
        distributions: ["binary"],
        preferredDistribution: "binary",
        compatible: true,
        installed: true,
        installedAgentId: "goose",
        installedVersion: "1.4.2",
        updateAvailable: false,
        enabled: true,
      },
      {
        id: "win-only-agent",
        name: "WinOnly Agent",
        version: "2.0.0",
        description: "Windows-only ACP binary.",
        iconUrl: null,
        website: null,
        repository: null,
        authors: ["Vendor"],
        distributions: ["binary"],
        preferredDistribution: null,
        compatible: false,
        installed: false,
        installedAgentId: null,
        installedVersion: null,
        updateAvailable: false,
        enabled: false,
      },
    ];

    const html = renderHarnessesPanel({
      gateway: fakeGateway,
      initialAgents: [],
      initialRegistryEntries,
    });

    expect(html).toContain("Install from ACP Registry");
    expect(html).toContain('placeholder="Search ACP Registry agents…"');
    expect(html).toContain("Codex ACP");
    expect(html).toContain("v0.9.1");
    expect(html).toContain("npx");
    expect(html).toContain('href="https://example.com/codex-docs"');
    expect(html).toContain("Docs");
    expect(html).toContain('src="https://cdn.example.com/codex.png"');

    expect(html).toContain("Goose");
    expect(html).toContain("Installed");
    expect(html).toContain('href="https://github.com/block/goose"');
    expect(html).toContain("Repository");

    expect(html).toContain("WinOnly Agent");
    expect(html).toContain("Unsupported OS");

    const installButtons = [...html.matchAll(/<button[^>]*>[\s\S]*?<\/button>/g)]
      .map((match) => match[0])
      .filter((button) => button.includes(">Install<") || button.includes("Install</span>"));
    expect(installButtons).toHaveLength(2);
    expect(installButtons[0]).not.toContain('aria-disabled="true"');
    expect(installButtons[1]).toContain('aria-disabled="true"');
  });

  it("should render Update, Update all, and Reinstall controls for outdated or unavailable registry harnesses", () => {
    const fakeGateway = {} as AcpGatewayClient;
    const initialAgents: AgentListing[] = [
      {
        id: "codex-acp",
        label: "Codex ACP",
        description: "OpenAI Codex adapter",
        command: "/tools/codex-acp/0.4.2/codex-acp",
        isAvailable: true,
        source: "registry",
        enabled: true,
        canUninstall: true,
        registryAgentId: "codex-acp",
        installedVersion: "0.4.2",
        latestVersion: "0.5.0",
        updateAvailable: true,
      },
      {
        id: "goose",
        label: "Goose",
        description: "Block Goose ACP agent",
        command: "/tools/goose/1.4.2/goose",
        isAvailable: false,
        source: "registry",
        enabled: true,
        canUninstall: true,
        registryAgentId: "goose",
        installedVersion: "1.4.2",
        latestVersion: "1.4.2",
        updateAvailable: false,
      },
    ];
    const initialRegistryEntries: AcpRegistrySearchEntry[] = [
      {
        id: "codex-acp",
        name: "Codex ACP",
        version: "0.5.0",
        description: "OpenAI Codex adapter for ACP.",
        iconUrl: null,
        website: null,
        repository: null,
        authors: ["Zed"],
        distributions: ["binary"],
        preferredDistribution: "binary",
        compatible: true,
        installed: true,
        installedAgentId: "codex-acp",
        installedVersion: "0.4.2",
        updateAvailable: true,
        enabled: true,
      },
      {
        id: "goose",
        name: "Goose",
        version: "1.4.2",
        description: "Open source AI developer agent.",
        iconUrl: null,
        website: null,
        repository: null,
        authors: ["Block"],
        distributions: ["binary"],
        preferredDistribution: "binary",
        compatible: true,
        installed: true,
        installedAgentId: "goose",
        installedVersion: "1.4.2",
        updateAvailable: false,
        enabled: true,
      },
    ];

    const html = renderHarnessesPanel({
      gateway: fakeGateway,
      initialAgents,
      initialRegistryEntries,
    });

    expect(html).toContain("Update all (1)");
    expect(html).toContain("Update v0.5.0");
    expect(html).toContain("Installed v0.4.2");
    expect(html).toContain("Reinstall");

    const updateButtons = [...html.matchAll(/<button[^>]*>[\s\S]*?<\/button>/g)]
      .map((match) => match[0])
      .filter((button) => button.includes(">Update<") || button.includes("Update</span>"));
    // One Update button on Configured harnesses row + one Update button on ACP Registry row
    expect(updateButtons).toHaveLength(2);
  });

  it("should show an empty configured harnesses message when zero harnesses are installed", () => {
    const fakeGateway = {} as AcpGatewayClient;
    const html = renderHarnessesPanel({
      gateway: fakeGateway,
      initialAgents: [],
      initialRegistryEntries: [],
    });

    expect(html).toContain("No harnesses configured yet. Install one from the ACP Registry or add a local ACP command below.");
    expect(html).not.toContain("Built-in");
  });

  it("should parse CLI arguments and KEY=VALUE environment variable lines cleanly", () => {
    expect(parseArgsInput('--stdio --model "claude sonnet" -v')).toEqual(["--stdio", "--model", "claude sonnet", "-v"]);
    expect(parseArgsInput("   ")).toEqual([]);

    expect(parseEnvLines("")).toEqual({});
    expect(parseEnvLines("FOO=bar\nAPI_TOKEN=abc=123\n")).toEqual({
      env: { FOO: "bar", API_TOKEN: "abc=123" },
    });
    expect(parseEnvLines("NOT_VALID").error).toContain("KEY=VALUE");
    expect(parseEnvLines("123BAD=val").error).toContain("Invalid environment variable name");
  });
});
