import { Theme } from "@astryxdesign/core/theme";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { AcpGatewayClient } from "../../acp/gateway-client";
import type { HarnessUsageSnapshot, SessionSummary } from "../../acp/types";
import { defaultThemeSlug, themes } from "../../astryx-themes";
import { reconcileTokenDraft } from "./connection-panel";
import { SettingsDialog, type SettingsDialogProps, type SettingsSectionId } from "./settings-dialog";

function renderSettings(overrides: Partial<SettingsDialogProps> = {}): string {
  const noop = () => {};
  return renderToStaticMarkup(
    <Theme theme={themes[defaultThemeSlug]}>
      <SettingsDialog
        isOpen
        onOpenChange={noop}
        colorMode="dark"
        onColorModeChange={noop}
        chatWidth="default"
        onChatWidthChange={noop}
        agentActivityPreviewMode="collapsed"
        onAgentActivityPreviewModeChange={noop}
        isAutoTitleEnabled
        onAutoTitleEnabledChange={noop}
        serverUrl=""
        gatewayUrl=""
        sandboxUrl=""
        erdUrl=""
        token="test-token"
        serverInfo={null}
        onSaveConnection={noop}
        {...overrides}
      />
    </Theme>,
  );
}

describe("SettingsDialog (Astryx settings-dialog template layout)", () => {
  it("should render a grouped SideNav with search and Appearance visual theme previews by default", () => {
    const html = renderSettings();

    expect(html).toContain("astryx-side-nav");
    expect(html).toContain('aria-label="Settings sections"');
    expect(html).toContain('placeholder="Search settings"');
    expect(html).toContain("Preferences");
    expect(html).toContain("Workspace");
    expect(html).toContain("Appearance");
    expect(html).toContain("Chat");
    expect(html).toContain("Voice dictation");
    expect(html).toContain("ACP Harnesses");
    expect(html).toContain("Harness usage");
    expect(html).toContain("Connection");
    expect(html).toContain("Keyboard shortcuts");
    expect(html).toContain('role="radiogroup"');
    expect(html).toContain("Color theme");
    expect(html).toContain("Light");
    expect(html).toContain("Dark");
    expect(html).toContain('aria-label="Close"');
    expect(html).not.toContain("Conversation width");
    expect(html).not.toContain("Save connection");
  });

  it("should render only the active section content in muted settings cards", () => {
    const cases: { section: SettingsSectionId; expected: string[]; absent: string[] }[] = [
      {
        section: "appearance",
        expected: ["Color theme", "Light", "Dark"],
        absent: ["Conversation width", "Save connection", "Zen mode (collapse or restore sub-sidebar panels)"],
      },
      {
        section: "chat",
        expected: [
          "Conversation",
          "Conversation width",
          "Default",
          "Wide",
          "Fill",
          "Agent activity preview",
          "Always expanded",
          "Always collapsed",
          "Auto",
          "Automatic session titles",
        ],
        absent: ["Color theme", "Save connection", "Zen mode (collapse or restore sub-sidebar panels)"],
      },
      {
        section: "read-aloud",
        expected: [
          "Read aloud",
          "Text to speech",
          "Show read-aloud controls for agent responses and Spaces documents",
          "Voice",
          "Speed",
          "Heart",
          "1×",
          "Saved in this browser.",
        ],
        absent: ["Color theme", "Conversation width", "Save connection"],
      },
      {
        section: "harnesses",
        expected: [
          "ACP Harnesses",
          "Enable built-in agents, install harnesses from the ACP Registry, or register local ACP commands.",
          "Agent gateway disconnected",
          "Open Connection settings",
        ],
        absent: ["Color theme", "Conversation width", "Save connection", "Zen mode (collapse or restore sub-sidebar panels)"],
      },
      {
        section: "usage",
        expected: [
          "Harness usage",
          "Quota windows, reset timers, and local token usage across connected harnesses.",
          "Connect the agent gateway to inspect live harness quotas and local usage.",
          "Open Connection settings",
        ],
        absent: ["Color theme", "Conversation width", "Save connection", "Zen mode (collapse or restore sub-sidebar panels)"],
      },
      {
        section: "connection",
        expected: [
          "Service endpoints",
          "Authentication",
          "speckit-rest",
          "Agent gateway",
          "Sandbox service",
          "ERD service",
          "Bearer token",
          'type="password"',
          "Save connection",
          "Reset",
        ],
        absent: ["Color theme", "Conversation width", "Zen mode (collapse or restore sub-sidebar panels)", "Edit connection"],
      },
      {
        section: "shortcuts",
        expected: [
          "Shortcuts",
          "Search, jump to a page, or run a Spec Kit phase",
          "Open Spaces for this project",
          "Show or hide left sub-sidebar panel",
          "Show or hide right sub-sidebar panel",
          "Zen mode (collapse or restore sub-sidebar panels)",
          "Collapse or expand primary navigation sidebar",
          "Save the open document",
        ],
        absent: ["Color theme", "Conversation width", "Save connection", "Zen mode in Focus", "Focus workspace"],
      },
    ];

    for (const { section, expected, absent } of cases) {
      const html = renderSettings({ initialSection: section });
      for (const text of expected) {
        expect(html, `section "${section}" should contain "${text}"`).toContain(text);
      }
      for (const text of absent) {
        expect(html, `section "${section}" should not contain "${text}"`).not.toContain(text);
      }
    }
  });

  it("should render configured service URLs and server version badge inline on the Connection pane", () => {
    const html = renderSettings({
      initialSection: "connection",
      serverUrl: "http://localhost:8787",
      gatewayUrl: "http://localhost:8788",
      sandboxUrl: "http://localhost:8789",
      erdUrl: "http://localhost:8790",
      serverInfo: { version: "0.4.2" },
    });

    expect(html).toContain('value="http://localhost:8787"');
    expect(html).toContain('value="http://localhost:8788"');
    expect(html).toContain('value="http://localhost:8789"');
    expect(html).toContain('value="http://localhost:8790"');
    expect(html).toContain("v0.4.2");
  });

  it("should render skeleton placeholders on the Harness usage pane while initial snapshots are loading", () => {
    const fakeGateway = {} as AcpGatewayClient;
    const html = renderSettings({
      initialSection: "usage",
      gateway: fakeGateway,
    });

    expect(html).toContain('aria-label="Loading harness usage"');
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain("astryx-skeleton");
  });

  it("should render provider switcher, quota pools, weekly cap notice, Active badge, and Refresh all on the Harness usage pane", () => {
    const now = new Date().toISOString();
    const fakeGateway = {} as AcpGatewayClient;
    const snapshots: HarnessUsageSnapshot[] = [
      {
        harnessId: "agy",
        label: "Google Antigravity",
        shortLabel: "Antigravity",
        status: "ok",
        planLabel: null,
        sourceLabel: "agy usage",
        fetchedAt: now,
        isStale: false,
        retryAfterSeconds: null,
        statusMessage: null,
        guidance: null,
        pools: [
          {
            id: "gemini",
            label: "Gemini Models",
            subtitle: "Gemini 4 Neon, Gemini 4 Carbon",
            windows: [
              {
                id: "five-hour",
                label: "Five Hour Limit Remaining",
                kind: "5h",
                usedPercent: 40,
                displayMode: "remaining",
                resetsAt: new Date(Date.now() + 2 * 3_600_000).toISOString(),
              },
              {
                id: "weekly",
                label: "Weekly Limit Remaining",
                kind: "weekly",
                usedPercent: 100,
                displayMode: "remaining",
                resetsAt: new Date(Date.now() + 3 * 86_400_000).toISOString(),
              },
            ],
          },
        ],
        extra: null,
        localStats: null,
      },
      {
        harnessId: "claude",
        label: "Claude Code",
        shortLabel: "Claude",
        status: "ok",
        planLabel: null,
        sourceLabel: "claude usage",
        fetchedAt: now,
        isStale: false,
        retryAfterSeconds: null,
        statusMessage: null,
        guidance: null,
        pools: [],
        extra: null,
        localStats: null,
      },
    ];
    const activeSession: SessionSummary = {
      id: "s-1",
      agentId: "agy",
      agentLabel: "Google Antigravity",
      projectId: "alpha",
      cwd: "/tmp/alpha",
      createdAt: now,
      lastActivityAt: now,
      status: "ready",
      isBusy: false,
      isLive: true,
      runId: "run-1",
      turnCount: 1,
      title: "Design",
      isArchived: false,
      reopen: "replay",
      endReason: null,
      pendingPermissions: 0,
      hasSpeckitTools: true,
      agentInfo: null,
    };

    const html = renderSettings({
      initialSection: "usage",
      gateway: fakeGateway,
      activeSession,
      initialUsageSnapshots: snapshots,
    });

    expect(html).toContain("Antigravity");
    expect(html).toContain("Claude");
    expect(html).toContain("Google Antigravity");
    expect(html).toContain("Active");
    expect(html).toContain("agy usage");
    expect(html).toContain("Refresh all");
    expect(html).toContain("Gemini Models");
    expect(html).toContain("Five Hour Limit Remaining");
    expect(html).toContain("60% left");
    expect(html).toContain("Weekly cap reached — 5-hour refreshes pause until weekly reset.");
  });

  it("should sync an untouched token draft on cross-tab updates while preserving unsaved edits", () => {
    expect(reconcileTokenDraft("token-1", "token-1", "token-2")).toBe("token-2");
    expect(reconcileTokenDraft("  token-1  ", "token-1", "")).toBe("");
    expect(reconcileTokenDraft("user-typing-draft", "token-1", "token-2")).toBe("user-typing-draft");
    expect(reconcileTokenDraft("user-typing-draft", "token-1", "")).toBe("user-typing-draft");
  });

  it("should render browser-wide persistence copy, shared-computer guidance, and an enabled Clear token button when connected", () => {
    const html = renderSettings({
      initialSection: "connection",
      token: "sk_live_secret_token_123",
    });

    expect(html).toContain("Saved across this browser");
    expect(html).toContain("shared");
    expect(html).not.toContain("sessionStorage");
    const clearButton = [...html.matchAll(/<button[^>]*>[\s\S]*?<\/button>/g)]
      .map((match) => match[0])
      .find((button) => button.includes("Clear token"));
    expect(clearButton).toBeDefined();
    expect(clearButton).not.toContain('aria-disabled="true"');
  });

  it("should disable Clear token when no token is saved", () => {
    const html = renderSettings({
      initialSection: "connection",
      token: "",
    });

    const clearButton = [...html.matchAll(/<button[^>]*>[\s\S]*?<\/button>/g)]
      .map((match) => match[0])
      .find((button) => button.includes("Clear token"));
    expect(clearButton).toBeDefined();
    expect(clearButton).toContain('aria-disabled="true"');
  });

  it("should display degraded storage warning in role=status without leaking the raw token", () => {
    const rawToken = "sk_secret_do_not_echo_789";
    const warning = "Browser-wide storage is unavailable; token is active for this tab only.";
    const html = renderSettings({
      initialSection: "connection",
      token: rawToken,
      tokenStorageWarning: warning,
    });

    const statusRegions = [...html.matchAll(/role="status"[^>]*>([\s\S]*?)<\//g)].map((match) => match[1] ?? "");
    expect(statusRegions.some((text) => text.includes(warning))).toBe(true);
    expect(statusRegions.every((text) => !text.includes(rawToken))).toBe(true);
  });
});
