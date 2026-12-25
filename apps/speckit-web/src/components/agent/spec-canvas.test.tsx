import fs from "node:fs";
import path from "node:path";
import { Theme } from "@astryxdesign/core/theme";
import type { BrowserSpecKitRestClient } from "@speckit-studio/client/browser";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { defaultThemeSlug, themes } from "../../astryx-themes";
import type { SddStatusData } from "../../utils/sdd-status";
import { McpServerDetailDialog, RegisterMcpDialog } from "./canvas/mcp-dialogs";
import {
  countEnabledTools,
  createDefaultProjectAgentConfig,
  filterCatalog,
  installCatalogMcp,
  MCP_CATALOG,
  parseEnvKeys,
  registerMcpServer,
  removeMcpServer,
  testMcpServerConnection,
  toggleMcpServer,
  toggleMcpServerTool,
  toggleSpeckitTools,
  updateMcpServer,
} from "./canvas/mock-agent-config";
import type { HarnessUsageSnapshot, UsageWindow } from "../../acp/types";
import { ProjectAgentPanel } from "./canvas/project-agent-panel";
import { HarnessUsageSection } from "./canvas/harness-usage-section";
import {
  formatHarnessShortLabel,
  formatRelativeUpdated,
  formatResetClock,
  formatResetCountdown,
  formatUsageWindowValue,
  getUsageBarMetrics,
  hasWeeklyCapReached,
  orderUsageSnapshots,
  resolveDefaultHarnessId,
} from "./canvas/harness-usage-format";
import { ProjectSkillsPanel } from "./canvas/project-skills-panel";
import {
  createCustomSkill,
  createDefaultProjectSkillsConfig,
  filterSkillRegistry,
  installRegistrySkill,
  parseAllowedTools,
  recordSkillUsage,
  removeSkill,
  renderSkillMarkdown,
  SKILL_REGISTRY,
  skillPath,
  updateSkill,
  validateSkillName,
} from "./canvas/mock-skills-config";
import { CreateSkillDialog, SkillDetailDialog } from "./canvas/skill-dialogs";
import { buildSpecOptions, NO_SPEC_VALUE, SpecSwitcher } from "./canvas/spec-switcher";
import { computeNextRecommendation } from "../../utils/stages";
import { resolveActiveFeatureId, resolveViewedSpecId, SpecCanvas, type CanvasTab } from "./spec-canvas";

const FAKE_CLIENT = {} as BrowserSpecKitRestClient;

const SAMPLE_STATUS: SddStatusData = {
  project: "speckit-studio",
  initialized: true,
  hasConstitution: true,
  activeFeature: "001-persistent-agent-sessions",
  features: [
    {
      id: "001-persistent-agent-sessions",
      directory: "specs/001-persistent-agent-sessions",
      active: true,
      files: ["spec.md", "plan.md", "tasks.md"],
      tasks: { total: 41, completed: 41, remaining: 0 },
    },
  ],
};

function renderCanvas(initialTab: CanvasTab): string {
  return renderToStaticMarkup(
    <Theme theme={themes[defaultThemeSlug]}>
      <SpecCanvas
        client={FAKE_CLIENT}
        projectId="speckit-studio"
        status={SAMPLE_STATUS}
        isStatusLoading={false}
        session={null}
        commands={[]}
        isReadonly={false}
        initialTab={initialTab}
        onUseCommand={() => {}}
        onRefreshStatus={() => {}}
      />
    </Theme>,
  );
}

describe("mock per-project agent & MCP config helpers", () => {
  it("should parse env variable keys from newline or comma-separated input without keeping values", () => {
    expect(parseEnvKeys("API_TOKEN=secret\nWORKSPACE_ID, API_TOKEN=other")).toEqual([
      "API_TOKEN",
      "WORKSPACE_ID",
    ]);
  });

  it("should validate and register custom stdio and http MCP servers", () => {
    const base = createDefaultProjectAgentConfig("speckit-studio");

    expect(
      registerMcpServer(base, {
        name: "",
        description: "",
        transport: "stdio",
        command: "npx",
        isEnabled: true,
      }).error,
    ).toContain("Server name is required");

    expect(
      registerMcpServer(base, {
        name: "speckit",
        description: "",
        transport: "http",
        url: "https://example.com/mcp",
        isEnabled: true,
      }).error,
    ).toContain("already registered");

    expect(
      registerMcpServer(base, {
        name: "Remote Docs",
        description: "",
        transport: "http",
        url: "",
        isEnabled: true,
      }).error,
    ).toContain("Endpoint URL is required");

    const ok = registerMcpServer(base, {
      name: "Memory Store",
      description: "Local knowledge graph",
      transport: "stdio",
      command: "npx",
      argsText: "-y @modelcontextprotocol/server-memory",
      envKeysText: "MEMORY_PATH=/tmp/mem.json",
      isEnabled: true,
    });
    expect(ok.error).toBeUndefined();
    expect(ok.created?.id).toBe("memory-store");
    expect(ok.created?.args).toEqual(["-y", "@modelcontextprotocol/server-memory"]);
    expect(ok.created?.envKeys).toEqual(["MEMORY_PATH"]);
    expect(ok.config.mcpServers.some((s) => s.id === "memory-store")).toBe(true);
  });

  it("should update an installed MCP server config and reject duplicate names or missing endpoints", () => {
    const base = createDefaultProjectAgentConfig("speckit-studio");

    expect(
      updateMcpServer(base, "filesystem", {
        name: "speckit",
        description: "Conflict",
        transport: "stdio",
        command: "npx",
        isEnabled: true,
      }).error,
    ).toContain("already exists");

    expect(
      updateMcpServer(base, "filesystem", {
        name: "filesystem",
        description: "Missing URL",
        transport: "http",
        url: "",
        isEnabled: true,
      }).error,
    ).toContain("Endpoint URL is required");

    const updated = updateMcpServer(base, "filesystem", {
      name: "Workspace FS",
      description: "Custom workspace root",
      transport: "stdio",
      command: "npx",
      argsText: "-y @modelcontextprotocol/server-filesystem ./apps",
      envKeysText: "FS_MODE=ro",
      isEnabled: true,
    });
    expect(updated.error).toBeUndefined();
    const server = updated.config.mcpServers.find((s) => s.id === "filesystem");
    expect(server?.name).toBe("Workspace FS");
    expect(server?.args).toEqual(["-y", "@modelcontextprotocol/server-filesystem", "./apps"]);
    expect(server?.envKeys).toEqual(["FS_MODE"]);
  });

  it("should toggle individual tools on an MCP server and update enabled tool count", () => {
    const base = createDefaultProjectAgentConfig("speckit-studio");
    const fsBefore = base.mcpServers.find((s) => s.id === "filesystem")!;
    expect(countEnabledTools(fsBefore)).toBe(4);

    const disabledOne = toggleMcpServerTool(base, "filesystem", "read_file", false);
    const fsAfterDisable = disabledOne.mcpServers.find((s) => s.id === "filesystem")!;
    expect(countEnabledTools(fsAfterDisable)).toBe(3);

    const reEnabled = toggleMcpServerTool(disabledOne, "filesystem", "read_file", true);
    const fsAfterEnable = reEnabled.mcpServers.find((s) => s.id === "filesystem")!;
    expect(countEnabledTools(fsAfterEnable)).toBe(4);
  });

  it("should install catalog entries idempotently and mark auth-required servers as needs-auth", () => {
    const base = createDefaultProjectAgentConfig("speckit-studio");
    const playwright = MCP_CATALOG.find((e) => e.id === "playwright")!;
    const linear = MCP_CATALOG.find((e) => e.id === "linear")!;

    const withPlaywright = installCatalogMcp(base, playwright);
    const installedPlaywright = withPlaywright.mcpServers.find((s) => s.id === "playwright");
    expect(installedPlaywright?.isEnabled).toBe(true);
    expect(installedPlaywright?.status).toBe("connected");

    // Installing again should not duplicate
    const again = installCatalogMcp(withPlaywright, playwright);
    expect(again.mcpServers.length).toBe(withPlaywright.mcpServers.length);

    const withLinear = installCatalogMcp(withPlaywright, linear);
    const installedLinear = withLinear.mcpServers.find((s) => s.id === "linear");
    expect(installedLinear?.isEnabled).toBe(false);
    expect(installedLinear?.status).toBe("needs-auth");
  });

  it("should prevent removing built-in speckit server while allowing removal of custom servers", () => {
    const base = createDefaultProjectAgentConfig("speckit-studio");
    expect(removeMcpServer(base, "speckit").mcpServers.some((s) => s.id === "speckit")).toBe(true);
    expect(removeMcpServer(base, "filesystem").mcpServers.some((s) => s.id === "filesystem")).toBe(false);
  });

  it("should keep hasSpeckitTools synchronized when toggling speckit MCP or the tools switch", () => {
    const base = createDefaultProjectAgentConfig("speckit-studio", true);
    const off = toggleMcpServer(base, "speckit", false);
    expect(off.hasSpeckitTools).toBe(false);
    expect(off.mcpServers.find((s) => s.id === "speckit")?.isEnabled).toBe(false);

    const backOn = toggleSpeckitTools(off, true);
    expect(backOn.hasSpeckitTools).toBe(true);
    expect(backOn.mcpServers.find((s) => s.id === "speckit")?.status).toBe("connected");
  });

  it("should mark a server connected with latency after testing its connection", () => {
    const base = createDefaultProjectAgentConfig("speckit-studio");
    const tested = testMcpServerConnection(base, "github");
    const github = tested.mcpServers.find((s) => s.id === "github");
    expect(github?.status).toBe("connected");
    expect(github?.isEnabled).toBe(true);
    expect(github?.latencyMs).toBeGreaterThan(0);
  });

  it("should filter the MCP catalog by name, publisher, and transport", () => {
    expect(filterCatalog(MCP_CATALOG, "playwright").map((e) => e.id)).toEqual(["playwright"]);
    expect(filterCatalog(MCP_CATALOG, "sse").map((e) => e.id)).toEqual(["linear"]);
    expect(filterCatalog(MCP_CATALOG, "")).toHaveLength(MCP_CATALOG.length);
  });
});

describe("mock Agent Skills Standard registry & config helpers", () => {
  it("should enforce Agent Skills Standard kebab-case naming rules", () => {
    expect(validateSkillName("api-contract-review")).toBeNull();
    expect(validateSkillName("v2-audit")).toBeNull();
    expect(validateSkillName("")).toContain("required");
    expect(validateSkillName("UpperCase")).toContain("lowercase");
    expect(validateSkillName("-leading-hyphen")).toContain("lowercase");
    expect(validateSkillName("double--hyphen")).toContain("lowercase");
    expect(validateSkillName("a".repeat(65))).toContain("64");
  });

  it("should parse allowed-tools preserving parenthesized tool patterns and render standard SKILL.md frontmatter", () => {
    expect(parseAllowedTools("Read Grep Bash(pnpm test:*) Read")).toEqual([
      "Read",
      "Grep",
      "Bash(pnpm test:*)",
    ]);

    const config = createDefaultProjectSkillsConfig("speckit-studio");
    const worktree = config.skills.find((s) => s.id === "worktree-start")!;
    expect(skillPath(worktree)).toBe(".agents/skills/worktree-start/SKILL.md");

    const markdown = renderSkillMarkdown(worktree);
    expect(markdown).toContain('name: "worktree-start"');
    expect(markdown).toContain('allowed-tools: "Bash(wt:*) Bash(git:*)"');
    expect(markdown).toContain("## Procedure");
  });

  it("should create, install, update, invoke, and remove skills while protecting built-ins", () => {
    const base = createDefaultProjectSkillsConfig("speckit-studio");

    const created = createCustomSkill(base, {
      name: "api-review",
      description: "Verify API error shapes and status codes.",
      scope: "project",
      activation: "auto",
      allowedToolsText: "Read Grep",
      instructions: "## Steps\n- Check routes.",
      isEnabled: true,
    });
    expect(created.error).toBeUndefined();
    expect(created.created?.allowedTools).toEqual(["Read", "Grep"]);

    const frontend = SKILL_REGISTRY.find((s) => s.id === "frontend-design")!;
    const installed = installRegistrySkill(created.config, frontend, "user");
    expect(installed.skills.find((s) => s.id === "frontend-design")?.scope).toBe("user");
    // Idempotent install
    expect(installRegistrySkill(installed, frontend).skills.length).toBe(installed.skills.length);

    const updated = updateSkill(installed, "api-review", {
      name: "api-review",
      description: "Updated API review rules.",
      scope: "user",
      activation: "manual",
      allowedToolsText: "Read Bash(pnpm test:*)",
      instructions: "## Updated",
      isEnabled: true,
    });
    expect(updated.error).toBeUndefined();
    expect(updated.config.skills.find((s) => s.id === "api-review")?.activation).toBe("manual");

    const used = recordSkillUsage(updated.config, "api-review");
    expect(used.skills.find((s) => s.id === "api-review")?.usage.invocations).toBe(1);
    expect(used.skills.find((s) => s.id === "api-review")?.usage.lastUsedLabel).toBe("Just now");

    // Built-in protected; custom removable
    expect(removeSkill(used, "speckit-specify").skills.some((s) => s.id === "speckit-specify")).toBe(true);
    expect(removeSkill(used, "api-review").skills.some((s) => s.id === "api-review")).toBe(false);

    expect(filterSkillRegistry(SKILL_REGISTRY, "supabase").map((e) => e.id)).toEqual(["postgres-migrations"]);
  });
});

function makeUsageSnapshots(): HarnessUsageSnapshot[] {
  const now = "2026-12-02T12:00:00.000Z";
  return [
    {
      harnessId: "claude",
      label: "Claude Code",
      shortLabel: "Claude",
      status: "ok",
      planLabel: "Max 5x",
      sourceLabel: "ACP session",
      fetchedAt: now,
      isStale: false,
      retryAfterSeconds: null,
      statusMessage: null,
      guidance: null,
      pools: [
        {
          id: "claude-core",
          windows: [
            {
              id: "claude-5h",
              label: "Current session (5h)",
              kind: "5h",
              usedPercent: 38,
              displayMode: "used",
              resetsAt: "2026-12-02T14:44:00.000Z",
            },
            {
              id: "claude-weekly",
              label: "Current week (all models)",
              kind: "weekly",
              usedPercent: 54,
              displayMode: "used",
              resetsAt: "2026-12-06T01:00:00.000Z",
            },
          ],
        },
      ],
      extra: {
        label: "Extra usage",
        value: "$4.20 / $50.00",
        detail: "Monthly overflow cap · resets Jan 1",
        tone: "neutral",
      },
      localStats: null,
    },
    {
      harnessId: "agy",
      label: "Google Antigravity",
      shortLabel: "Antigravity",
      status: "ok",
      planLabel: "Google AI Pro",
      sourceLabel: "agy usage",
      fetchedAt: now,
      isStale: false,
      retryAfterSeconds: null,
      statusMessage: null,
      guidance: null,
      pools: [
        {
          id: "agy-gemini",
          label: "Gemini Models",
          subtitle: "Gemini 3 Pro · Flash",
          windows: [
            {
              id: "agy-gemini-5h",
              label: "5-hour rolling pool",
              kind: "5h",
              usedPercent: 28,
              displayMode: "remaining",
              resetsAt: "2026-12-02T15:18:00.000Z",
            },
          ],
        },
        {
          id: "agy-partner",
          label: "Partner Models",
          subtitle: "Claude · GPT-OSS",
          windows: [
            {
              id: "agy-partner-weekly",
              label: "Weekly partner cap",
              kind: "weekly",
              usedPercent: 78,
              displayMode: "remaining",
              resetsAt: "2026-12-05T12:00:00.000Z",
            },
          ],
        },
      ],
      extra: {
        label: "Google AI Credits",
        value: "$18.40 remaining",
        detail: "Over-quota overflow pool",
        tone: "neutral",
      },
      localStats: null,
    },
    {
      harnessId: "opencode",
      label: "opencode",
      shortLabel: "opencode",
      status: "ok",
      planLabel: "Local stats",
      sourceLabel: "opencode stats",
      fetchedAt: now,
      isStale: false,
      retryAfterSeconds: null,
      statusMessage: null,
      guidance: null,
      pools: [
        {
          id: "opencode-go",
          label: "OpenCode Go",
          windows: [
            {
              id: "opencode-5h",
              label: "5-hour burst window",
              kind: "5h",
              usedPercent: 18,
              displayMode: "used",
              resetsAt: "2026-12-02T13:12:00.000Z",
            },
            {
              id: "opencode-monthly",
              label: "Monthly allowance",
              kind: "monthly",
              usedPercent: 73,
              displayMode: "used",
              resetsAt: "2027-01-01T00:00:00.000Z",
              valueText: "$14.60 / $20.00",
            },
          ],
        },
      ],
      extra: null,
      localStats: {
        periodLabel: "Last 7 days",
        sessions: 14,
        inputTokens: 120_000,
        outputTokens: 45_000,
        totalTokens: 165_000,
        estimatedCostUsd: 3.42,
        topModels: [{ model: "anthropic/claude-sonnet-4", tokens: 110_000, costUsd: 2.9 }],
      },
    },
  ];
}

describe("harness usage helpers and formatting (T15)", () => {
  it("should resolve the default harness from session agentId with Antigravity fallback, order agy first, and normalize agy shortLabel", () => {
    const snapshots = makeUsageSnapshots();
    expect(resolveDefaultHarnessId(null, snapshots)).toBe("agy");
    expect(resolveDefaultHarnessId({ agentId: "claude" } as never, snapshots)).toBe("claude");
    expect(resolveDefaultHarnessId({ agentId: "agy" } as never, snapshots)).toBe("agy");
    expect(resolveDefaultHarnessId({ agentId: "opencode" } as never, snapshots)).toBe("opencode");
    expect(resolveDefaultHarnessId({ agentId: "unknown" } as never, snapshots)).toBe("agy");
    expect(orderUsageSnapshots([snapshots[0]!, snapshots[2]!, snapshots[1]!]).map((s) => s.harnessId)).toEqual([
      "agy",
      "claude",
      "opencode",
    ]);
    expect(formatHarnessShortLabel({ harnessId: "agy", shortLabel: "agy" })).toBe("Antigravity");
    expect(formatHarnessShortLabel({ harnessId: "claude", shortLabel: "Claude" })).toBe("Claude");
  });

  it("should format used vs remaining windows, countdowns (<24h and >=24h), clocks, and relative freshness", () => {
    const snapshots = makeUsageSnapshots();
    const claude5h = snapshots[0]!.pools[0]!.windows[0]!;
    expect(formatUsageWindowValue(claude5h)).toBe("38% used");
    expect(getUsageBarMetrics(claude5h)).toEqual({ value: 38, variant: "accent" });

    const agyGemini5h = snapshots[1]!.pools[0]!.windows[0]!;
    expect(formatUsageWindowValue(agyGemini5h)).toBe("72% left");
    expect(getUsageBarMetrics(agyGemini5h)).toEqual({ value: 72, variant: "success" });

    const agyPartnerWeekly = snapshots[1]!.pools[1]!.windows[0]!;
    expect(formatUsageWindowValue(agyPartnerWeekly)).toBe("22% left");
    expect(getUsageBarMetrics(agyPartnerWeekly)).toEqual({ value: 22, variant: "warning" });

    const criticalRemaining: UsageWindow = {
      id: "crit",
      label: "Flash",
      kind: "model",
      usedPercent: 95,
      displayMode: "remaining",
      resetsAt: null,
    };
    expect(getUsageBarMetrics(criticalRemaining)).toEqual({ value: 5, variant: "error" });

    const opencodeMonthly = snapshots[2]!.pools[0]!.windows[1]!;
    expect(formatUsageWindowValue(opencodeMonthly)).toBe("$14.60 / $20.00");

    const nowMs = Date.parse("2026-12-02T12:00:00.000Z");
    expect(formatResetCountdown("2026-12-02T14:44:00.000Z", nowMs)).toBe("in 2h 44m");
    expect(formatResetCountdown("2026-12-05T15:00:00.000Z", nowMs)).toBe("in 3d 3h");
    expect(formatResetCountdown(null, nowMs)).toBeNull();
    expect(formatResetClock("2026-12-02T14:44:00.000Z", nowMs)).toBeTruthy();

    expect(formatRelativeUpdated("2026-12-02T11:59:45.000Z", nowMs)).toBe("Just now");
    expect(formatRelativeUpdated("2026-12-02T11:48:00.000Z", nowMs)).toBe("12m ago");
    expect(formatRelativeUpdated("2026-12-02T09:00:00.000Z", nowMs)).toBe("3h ago");
    expect(formatRelativeUpdated(null, nowMs)).toBe("Never fetched");
  });

  it("should detect weekly lockouts when a weekly window reaches 100%", () => {
    const snapshots = makeUsageSnapshots();
    expect(hasWeeklyCapReached(snapshots[0]!)).toBe(false);

    const capped: HarnessUsageSnapshot = {
      ...snapshots[0]!,
      pools: [
        {
          id: "claude-core",
          windows: snapshots[0]!.pools[0]!.windows.map((w) =>
            w.kind === "weekly" ? { ...w, usedPercent: 100 } : w,
          ),
        },
      ],
    };
    expect(hasWeeklyCapReached(capped)).toBe(true);
  });
});

describe("SpecCanvas tabbed layout and MCP dialogs", () => {
  it("should render Spec and Agent tabs with Spec workflow content on the Spec tab", () => {
    const html = renderCanvas("spec");
    expect(html).toContain("Spec");
    expect(html).toContain("Agent");
    expect(html).toContain("001-persistent-agent-sessions");
    expect(html).toContain("Phases");
    expect(html).toContain("Next step");
  });

  it("should render per-project MCP servers, config/tools icon buttons, and always-visible Harness usage when session is null (T16)", () => {
    const html = renderCanvas("agent");
    expect(html).toContain("speckit-studio");
    expect(html).toContain("MCP servers");
    expect(html).toContain("Register");
    expect(html).toContain("Installed (3)");
    expect(html).toContain("filesystem");
    expect(html).toContain("View available tools for filesystem");
    expect(html).toContain("View or modify filesystem config");
    expect(html).toContain("Agent customization");
    expect(html).toMatch(/aria-expanded="false"[^>]*>[\s\S]*Agent customization/);
    expect(html).toContain("Project instructions");
    expect(html).toContain("Harness usage");
    expect(html).toMatch(/aria-expanded="true"[^>]*>[\s\S]*Harness usage/);
    expect(html).not.toContain("Reset mock defaults");
  });

  it("should render agy dual-pool remaining quotas, opencode local stats, and segmented switcher for 3 harnesses", () => {
    const config = createDefaultProjectAgentConfig("speckit-studio");
    const snapshots = makeUsageSnapshots();

    const agyHtml = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]}>
        <ProjectAgentPanel
          projectId="speckit-studio"
          session={{ id: "s1", agentId: "agy" } as never}
          isReadonly={false}
          config={config}
          initialUsageSnapshots={snapshots}
          initialUsageHarness="agy"
          onConfigChange={() => {}}
        />
      </Theme>,
    );
    expect(agyHtml).toContain("Google Antigravity");
    expect(agyHtml).toContain("Active");
    expect(agyHtml).toContain('data-harness-logo="claude"');
    expect(agyHtml).toContain('data-harness-logo="agy"');
    expect(agyHtml).toContain('data-harness-logo="opencode"');
    expect(agyHtml.indexOf('data-harness-logo="agy"')).toBeLessThan(agyHtml.indexOf('data-harness-logo="claude"'));
    expect(agyHtml).toContain(">Antigravity<");
    expect(agyHtml).toContain("Gemini Models");
    expect(agyHtml).toMatch(
      /class="astryx-stack-item[^"]*"[^>]*data-size="static"[^>]*><span[^>]*>Gemini Models<\/span><\/div><div[^>]*class="astryx-stack-item[^"]*"[^>]*data-size="fill"[^>]*><span[^>]*>Gemini 3 Pro · Flash<\/span>/,
    );
    expect(agyHtml).toContain("Partner Models");
    expect(agyHtml).toContain("72% left");
    expect(agyHtml).toContain("Google AI Credits");

    const opencodeHtml = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]}>
        <ProjectAgentPanel
          projectId="speckit-studio"
          session={null}
          isReadonly={false}
          config={config}
          initialUsageSnapshots={snapshots}
          initialUsageHarness="opencode"
          onConfigChange={() => {}}
        />
      </Theme>,
    );
    expect(opencodeHtml).toContain("OpenCode Go");
    expect(opencodeHtml).toContain("5-hour burst window");
    expect(opencodeHtml).toContain("$14.60 / $20.00");
    expect(opencodeHtml).toContain("Last 7 days");
    expect(opencodeHtml).toContain("165K");
  });

  it("should scale switcher to Selector at 4+ harnesses and enable search + neutral logo at 7+ custom harnesses (T18)", () => {
    const base = makeUsageSnapshots();
    const fourHarnesses: HarnessUsageSnapshot[] = [
      ...base,
      {
        harnessId: "codex-cli",
        label: "Codex CLI",
        shortLabel: "Codex",
        status: "unsupported",
        planLabel: null,
        sourceLabel: null,
        fetchedAt: null,
        isStale: false,
        retryAfterSeconds: null,
        statusMessage: "Usage telemetry is not yet supported for Codex CLI.",
        guidance: "Custom ACP harness",
        pools: [],
        extra: null,
        localStats: null,
      },
    ];
    const fourHtml = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]}>
        <HarnessUsageSection
          session={null}
          snapshots={fourHarnesses}
          initialHarness="codex-cli"
          onRefresh={() => {}}
        />
      </Theme>,
    );
    expect(fourHtml).not.toContain('role="radiogroup"');
    expect(fourHtml).toContain("astryx-selector");
    expect(fourHtml).toContain("Codex CLI");
    expect(fourHtml).toContain("lucide-bot");
    expect(fourHtml).toContain("Usage telemetry is not yet supported for Codex CLI.");

    const eightHarnesses: HarnessUsageSnapshot[] = [
      ...fourHarnesses,
      ...["goose", "aider", "cline", "custom-ai"].map((id) => ({
        ...fourHarnesses[3]!,
        harnessId: id,
        label: id.toUpperCase(),
        shortLabel: id,
      })),
    ];
    const eightHtml = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]}>
        <HarnessUsageSection
          session={{ id: "s1", agentId: "claude" } as never}
          snapshots={eightHarnesses}
          onRefresh={() => {}}
        />
      </Theme>,
    );
    expect(eightHtml).toContain("astryx-selector");
    expect(eightHtml).toContain("Active");
  });

  it("should render accessible status notices without fake 0% bars across all degraded statuses (T17)", () => {
    const base = makeUsageSnapshots()[0]!;
    const cases: Array<{ snapshot: HarnessUsageSnapshot; expectText: string; allowBars: boolean }> = [
      {
        snapshot: {
          ...base,
          harnessId: "agy",
          label: "Google Antigravity",
          status: "api_key",
          statusMessage: "GEMINI_API_KEY is active — switch to OAuth login to track Google AI quota.",
          guidance: "Remove GEMINI_API_KEY and sign in via agy.",
          pools: [],
          extra: null,
        },
        expectText: "API key mode",
        allowBars: false,
      },
      {
        snapshot: {
          ...base,
          status: "unauthenticated",
          statusMessage: "Sign in to Claude Code to inspect usage.",
          guidance: "Run claude auth login.",
          pools: [],
          extra: null,
        },
        expectText: "Sign in required",
        allowBars: false,
      },
      {
        snapshot: {
          ...base,
          status: "not_installed",
          statusMessage: "Claude Code CLI was not found on PATH.",
          guidance: "npm i -g @anthropic-ai/claude-code",
          pools: [],
          extra: null,
        },
        expectText: "Not installed",
        allowBars: false,
      },
      {
        snapshot: {
          ...base,
          status: "partial",
          statusMessage: "Waiting for next Claude Code turn to receive live quota headers.",
          guidance: "Send a prompt or click Refresh.",
          pools: [],
          extra: null,
        },
        expectText: "Awaiting turn data",
        allowBars: false,
      },
      {
        snapshot: {
          ...base,
          status: "rate_limited",
          retryAfterSeconds: 45,
          isStale: true,
          statusMessage: "Provider rate limited requests.",
          guidance: "Try again in 45s.",
          pools: [],
          extra: null,
        },
        expectText: "Rate limited",
        allowBars: false,
      },
      {
        snapshot: {
          ...base,
          status: "error",
          isStale: true,
          statusMessage: "CLI exited with status 1.",
          guidance: "Retry in a moment.",
        },
        expectText: "Retry",
        allowBars: true,
      },
    ];

    for (const c of cases) {
      const html = renderToStaticMarkup(
        <Theme theme={themes[defaultThemeSlug]}>
          <HarnessUsageSection session={null} snapshots={[c.snapshot]} onRefresh={() => {}} />
        </Theme>,
      );
      expect(html).toContain(c.expectText);
      expect(html).toContain(c.snapshot.statusMessage!);
      if (!c.allowBars) {
        expect(html).not.toContain('role="progressbar"');
      } else {
        expect(html).toContain("Stale");
        expect(html).toContain("38% used");
      }
    }

    // Blank unfetched snapshot renders centered Refresh usage button without banners or bars
    const unfetchedHtml = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]}>
        <HarnessUsageSection
          session={null}
          snapshots={[
            {
              ...base,
              status: "partial",
              planLabel: null,
              sourceLabel: null,
              fetchedAt: null,
              isStale: false,
              statusMessage: null,
              guidance: null,
              pools: [],
              extra: null,
              localStats: null,
            },
          ]}
          onRefresh={() => {}}
        />
      </Theme>,
    );
    expect(unfetchedHtml).toContain("No cached usage yet.");
    expect(unfetchedHtml).toContain("Refresh usage");
    expect(unfetchedHtml).not.toContain("astryx-banner");
    expect(unfetchedHtml).not.toContain('role="progressbar"');
  });

  it("should render the Skills tab with Agent Skills Standard registry, discovery settings, and skill actions", () => {
    const html = renderCanvas("skills");
    expect(html).toContain("Skills");
    expect(html).toContain("Agent Skills");
    expect(html).toContain("Skill registry");
    expect(html).toContain("New skill");
    expect(html).toContain("speckit-specify");
    expect(html).toContain("worktree-start");
    expect(html).toContain("View usage for worktree-start");
    expect(html).toContain("View or modify worktree-start config");
    expect(html).toContain("Discovery &amp; standard");
    expect(html).toContain(".agents/skills/*/SKILL.md");
  });

  it("should render usage and config icon buttons for installed skills in the Registry view", () => {
    const config = createDefaultProjectSkillsConfig("speckit-studio");
    const html = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]}>
        <ProjectSkillsPanel
          projectId="speckit-studio"
          isReadonly={false}
          config={config}
          initialView="registry"
          onConfigChange={() => {}}
          onUseCommand={() => {}}
        />
      </Theme>,
    );
    expect(html).toContain("View usage for worktree-start");
    expect(html).toContain("View or modify worktree-start config");
    expect(html).toContain("frontend-design");
    expect(html).toContain("Install");
  });

  it("should render CreateSkillDialog and SkillDetailDialog (Config, Usage, SKILL.md tabs) with scrollable layouts", () => {
    const config = createDefaultProjectSkillsConfig("speckit-studio");
    const worktree = config.skills.find((s) => s.id === "worktree-start")!;

    const createHtml = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]}>
        <CreateSkillDialog
          isOpen
          onOpenChange={() => {}}
          projectId="speckit-studio"
          defaultScope="project"
          isReadonly={false}
          onCreate={() => null}
        />
      </Theme>,
    );
    expect(createHtml).toContain("New Agent Skill");
    expect(createHtml).toContain("astryx-layout-content");

    const usageHtml = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]}>
        <SkillDetailDialog
          skill={worktree}
          initialTab="usage"
          projectId="speckit-studio"
          isReadonly={false}
          onClose={() => {}}
          onUpdate={() => null}
          onRemove={() => {}}
          onInvokeSkill={() => {}}
        />
      </Theme>,
    );
    expect(usageHtml).toContain("Use /worktree-start in chat");
    expect(usageHtml).toContain("Example prompts");

    const specHtml = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]}>
        <SkillDetailDialog
          skill={worktree}
          initialTab="spec"
          projectId="speckit-studio"
          isReadonly={false}
          onClose={() => {}}
          onUpdate={() => null}
          onRemove={() => {}}
          onInvokeSkill={() => {}}
        />
      </Theme>,
    );
    expect(specHtml).toContain(".agents/skills/worktree-start/SKILL.md");
    expect(specHtml).toContain("allowed-tools");
  });

  it("should render config and available tools icon buttons for installed MCPs in the Install catalog view", () => {
    const config = createDefaultProjectAgentConfig("speckit-studio");
    const html = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]}>
        <ProjectAgentPanel
          projectId="speckit-studio"
          session={null}
          isReadonly={false}
          config={config}
          initialMcpView="catalog"
          onConfigChange={() => {}}
        />
      </Theme>,
    );
    // GitHub is pre-installed in the default mock config, so it should expose tools & config icon buttons
    expect(html).toContain("View available tools for GitHub");
    expect(html).toContain("View or modify GitHub config");
    expect(html).toContain("Installed · stdio · 5/5 tools");
    // Context7 Docs is not yet installed, so it should show the Install button
    expect(html).toContain("Context7 Docs");
    expect(html).toContain("Install");
  });

  it("should render RegisterMcpDialog and McpServerDetailDialog (Config & Tools tabs) with scrollable layouts", () => {
    const config = createDefaultProjectAgentConfig("speckit-studio");
    const registerHtml = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]}>
        <RegisterMcpDialog
          isOpen
          onOpenChange={() => {}}
          projectId="speckit-studio"
          isReadonly={false}
          onRegister={() => null}
        />
      </Theme>,
    );
    expect(registerHtml).toContain("Register MCP server");
    expect(registerHtml).toContain("astryx-layout-content");

    const fsServer = config.mcpServers.find((s) => s.id === "filesystem")!;
    const configHtml = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]}>
        <McpServerDetailDialog
          server={fsServer}
          initialTab="config"
          projectId="speckit-studio"
          isReadonly={false}
          onClose={() => {}}
          onToggle={() => {}}
          onUpdate={() => null}
          onToggleTool={() => {}}
          onTestConnection={() => {}}
          onRemove={() => {}}
        />
      </Theme>,
    );
    expect(configHtml).toContain("Server name");
    expect(configHtml).toContain("Available tools");
    expect(configHtml).toContain("astryx-layout-content");

    const toolsHtml = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]}>
        <McpServerDetailDialog
          server={fsServer}
          initialTab="tools"
          projectId="speckit-studio"
          isReadonly={false}
          onClose={() => {}}
          onToggle={() => {}}
          onUpdate={() => null}
          onToggleTool={() => {}}
          onTestConnection={() => {}}
          onRemove={() => {}}
        />
      </Theme>,
    );
    expect(toolsHtml).toContain("read_file");
    expect(toolsHtml).toContain("Read file contents within the allowed workspace scope");
    expect(toolsHtml).toContain("4 of 4 tools enabled for speckit-studio");
  });

  it("should style all Collapsible triggers with padded, rounded hover bounds in styles.css", () => {
    const css = fs.readFileSync(path.resolve(process.cwd(), "src/styles.css"), "utf8");
    expect(css).toMatch(/\.astryx-collapsible-trigger\s*\{[^}]*padding-inline:\s*var\(--spacing-2\)/);
    expect(css).toMatch(/\.astryx-collapsible-trigger\s*\{[^}]*padding-block:\s*var\(--spacing-1-5\)/);
    expect(css).toMatch(/\.astryx-collapsible-trigger\s*\{[^}]*border-radius:\s*var\(--radius-element\)/);
    expect(css).toMatch(/\.astryx-card\s+\.astryx-collapsible-trigger\s*\{[^}]*margin-inline:\s*0/);
  });
});

describe("Spec tab None / unselected spec state", () => {
  it("should include a None option before a divider when features exist and return empty when none exist", () => {
    expect(buildSpecOptions([], null)).toEqual([]);

    const options = buildSpecOptions(SAMPLE_STATUS.features, SAMPLE_STATUS.activeFeature);
    expect(options).toHaveLength(3);
    expect(options[0]).toEqual({
      value: NO_SPEC_VALUE,
      label: "None",
      description: "No feature spec selected yet",
    });
    expect(options[1]).toEqual({ type: "divider" });
    expect(options[2]).toEqual({
      value: "001-persistent-agent-sessions",
      label: "001-persistent-agent-sessions",
      description: "Active · 41/41 tasks",
    });
  });

  it("should not auto-pick the first feature when activeFeature is null and should preserve explicit None selection", () => {
    const noActiveStatus: SddStatusData = {
      ...SAMPLE_STATUS,
      activeFeature: null,
    };
    expect(resolveActiveFeatureId(noActiveStatus)).toBeNull();
    expect(resolveActiveFeatureId({ ...SAMPLE_STATUS, activeFeature: "999-missing" })).toBeNull();
    expect(resolveActiveFeatureId(SAMPLE_STATUS)).toBe("001-persistent-agent-sessions");

    // Explicit None stays null even when an active feature exists on disk
    expect(resolveViewedSpecId({ kind: "none" }, SAMPLE_STATUS.features, "001-persistent-agent-sessions")).toBeNull();
    // Follow-active mirrors activeFeatureId (including null)
    expect(resolveViewedSpecId({ kind: "follow-active" }, SAMPLE_STATUS.features, null)).toBeNull();
    expect(resolveViewedSpecId({ kind: "follow-active" }, SAMPLE_STATUS.features, "001-persistent-agent-sessions")).toBe(
      "001-persistent-agent-sessions",
    );
    // Explicit feature falls back to activeFeatureId only if that feature disappears
    expect(
      resolveViewedSpecId(
        { kind: "feature", id: "001-persistent-agent-sessions" },
        SAMPLE_STATUS.features,
        null,
      ),
    ).toBe("001-persistent-agent-sessions");
    expect(
      resolveViewedSpecId(
        { kind: "feature", id: "999-deleted" },
        SAMPLE_STATUS.features,
        "001-persistent-agent-sessions",
      ),
    ).toBe("001-persistent-agent-sessions");
  });

  it("should distinguish starting a new spec vs first spec when no spec is selected", () => {
    const withExisting = computeNextRecommendation({ ...SAMPLE_STATUS, activeFeature: null }, null);
    expect(withExisting.phase).toBe("specify");
    expect(withExisting.title).toBe("Start a new feature spec");

    const withoutExisting = computeNextRecommendation(
      { ...SAMPLE_STATUS, activeFeature: null, features: [] },
      null,
    );
    expect(withoutExisting.phase).toBe("specify");
    expect(withoutExisting.title).toBe("Start your first feature spec");
  });

  it("should default SpecCanvas to None when activeFeature is null even if features exist", () => {
    const statusWithoutActive: SddStatusData = {
      ...SAMPLE_STATUS,
      activeFeature: null,
      features: SAMPLE_STATUS.features.map((f) => ({ ...f, active: false })),
    };

    const html = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]}>
        <SpecCanvas
          client={FAKE_CLIENT}
          projectId="speckit-studio"
          status={statusWithoutActive}
          isStatusLoading={false}
          session={null}
          commands={[]}
          isReadonly={false}
          initialTab="spec"
          onUseCommand={() => {}}
          onRefreshStatus={() => {}}
        />
      </Theme>,
    );

    expect(html).toContain(">None<");
    expect(html).toContain("Start a new feature spec");
    expect(html).toContain("1 of 9 done");
    expect(html).not.toContain("Active spec");
    expect(html).not.toContain("41/41 tasks");
  });

  it("should show a view-only notice when None is viewed while an active spec exists, and accurate copy when viewing a spec with no active spec", () => {
    const noneWithActiveHtml = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]}>
        <SpecSwitcher
          features={SAMPLE_STATUS.features}
          activeFeatureId="001-persistent-agent-sessions"
          viewedFeature={null}
          isReadonly={false}
          onView={() => {}}
          onMakeActive={() => {}}
          onNewSpec={() => {}}
        />
      </Theme>,
    );

    expect(noneWithActiveHtml).toContain(">None<");
    expect(noneWithActiveHtml).toContain("No spec selected. Agents still work on 001-persistent-agent-sessions.");
    expect(noneWithActiveHtml).toContain("View 001-persistent-agent-sessions");
    expect(noneWithActiveHtml).not.toContain("Active spec");
    expect(noneWithActiveHtml).not.toContain("41/41 tasks");

    const viewingWithNoActiveHtml = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]}>
        <SpecSwitcher
          features={SAMPLE_STATUS.features}
          activeFeatureId={null}
          viewedFeature={SAMPLE_STATUS.features[0] ?? null}
          isReadonly={false}
          onView={() => {}}
          onMakeActive={() => {}}
          onNewSpec={() => {}}
        />
      </Theme>,
    );

    expect(viewingWithNoActiveHtml).toContain("Viewing only. No active spec is set yet.");
    expect(viewingWithNoActiveHtml).toContain("Make this the active spec");
  });
});
