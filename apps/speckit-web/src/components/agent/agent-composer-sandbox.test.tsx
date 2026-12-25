import { Theme } from "@astryxdesign/core/theme";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DEFAULT_SANDBOX_SETTINGS, resolveSandboxToggleState } from "../../acp/sandbox-options";
import type { AgentListing, SandboxRuntime } from "../../acp/types";
import { defaultThemeSlug, themes } from "../../astryx-themes";
import { AgentComposer, OptionsMenuContent, type ComposerHarness } from "./agent-composer";

const claude: AgentListing = {
  id: "claude",
  label: "Claude Code",
  description: "",
  command: "claude-agent-acp",
  isAvailable: true,
  canSandbox: true,
};

const readyRuntime: SandboxRuntime = {
  isInstalled: true,
  version: "v0.54.1",
  isSignedIn: true,
  globalPreset: "allow-all",
  installHint: "brew install docker/tap/sbx",
};

function makeHarnessWithSandbox(options: { isLocked: boolean; isEnabled: boolean }): ComposerHarness {
  const noop = () => {};
  const state = resolveSandboxToggleState({
    agent: claude,
    runtime: readyRuntime,
    projectSettings: DEFAULT_SANDBOX_SETTINGS,
    userOverrideEnabled: options.isEnabled,
    userOverrideMode: options.isEnabled ? "shared" : null,
    isLocked: options.isLocked,
  });

  return {
    agents: [claude],
    agentId: "claude",
    onAgentChange: noop,
    canSwitchAgent: !options.isLocked,
    modes: null,
    configOptions: [],
    usage: null,
    onSetMode: noop,
    onSetConfig: noop,
    speckitTools: { value: true, onChange: noop, isAvailable: true, isLocked: options.isLocked },
    sandbox: { state, onToggle: noop, onModeChange: noop },
  };
}

function renderComposerWithSandbox(options: { isLocked: boolean; isEnabled: boolean }): string {
  const noop = () => {};
  const harness = makeHarnessWithSandbox(options);

  return renderToStaticMarkup(
    <Theme theme={themes[defaultThemeSlug]}>
      <AgentComposer
        value=""
        onChange={noop}
        onSubmit={noop}
        onStop={noop}
        agentLabel="Claude Code"
        status="ready"
        isBusy={false}
        isDisabled={false}
        isStarting={false}
        commands={[]}
        harness={harness}
      />
    </Theme>,
  );
}

function renderOptionsMenuWithSandbox(options: { isLocked: boolean; isEnabled: boolean }): string {
  const harness = makeHarnessWithSandbox(options);
  return renderToStaticMarkup(
    <Theme theme={themes[defaultThemeSlug]}>
      <OptionsMenuContent harness={harness} />
    </Theme>,
  );
}

describe("AgentComposer sandbox toggle visibility", () => {
  it("should hide Run in sandbox and its locked notice in a started non-sandboxed conversation", () => {
    const composerHtml = renderComposerWithSandbox({ isLocked: true, isEnabled: false });
    expect(composerHtml).not.toContain("Run in sandbox");
    expect(composerHtml).not.toContain("Fixed for this chat; start a new chat to change");

    const menuHtml = renderOptionsMenuWithSandbox({ isLocked: true, isEnabled: false });
    expect(menuHtml).not.toContain("Run in sandbox");
  });

  it("should place Run in sandbox inside the Options menu instead of inline in the footer before the first message", () => {
    const composerHtml = renderComposerWithSandbox({ isLocked: false, isEnabled: false });
    expect(composerHtml).not.toContain("Run in sandbox");

    const menuHtml = renderOptionsMenuWithSandbox({ isLocked: false, isEnabled: false });
    expect(menuHtml).toContain("Sandbox");
    expect(menuHtml).toContain("Run in sandbox");
    expect(menuHtml).not.toContain("Shared folder");
  });

  it("should show sandbox mode radios in the Options menu and policy summary in the composer header when enabled", () => {
    const composerHtml = renderComposerWithSandbox({ isLocked: true, isEnabled: true });
    expect(composerHtml).not.toContain("Run in sandbox");
    expect(composerHtml).toContain("Policy: allow-all");

    const menuHtml = renderOptionsMenuWithSandbox({ isLocked: true, isEnabled: true });
    expect(menuHtml).toContain("Run in sandbox");
    expect(menuHtml).toContain("Shared folder");
    expect(menuHtml).toContain("Isolated copy");
  });

  it("should omit sandbox disabledReason from the composer bar while keeping it in the Options menu", () => {
    const noop = () => {};
    const notInstalledRuntime: SandboxRuntime = {
      isInstalled: false,
      isSignedIn: false,
      globalPreset: "uninitialized",
      installHint: "brew install docker/tap/sbx && sbx login && sbx policy init allow-all",
    };
    const state = resolveSandboxToggleState({
      agent: claude,
      runtime: notInstalledRuntime,
      projectSettings: DEFAULT_SANDBOX_SETTINGS,
      userOverrideEnabled: null,
      userOverrideMode: null,
      isLocked: false,
    });
    const harness: ComposerHarness = {
      agents: [claude],
      agentId: "claude",
      onAgentChange: noop,
      canSwitchAgent: true,
      modes: null,
      configOptions: [],
      usage: null,
      onSetMode: noop,
      onSetConfig: noop,
      speckitTools: { value: true, onChange: noop, isAvailable: true, isLocked: false },
      sandbox: { state, onToggle: noop, onModeChange: noop },
    };

    const composerHtml = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]}>
        <AgentComposer
          value=""
          onChange={noop}
          onSubmit={noop}
          onStop={noop}
          agentLabel="Claude Code"
          status={null}
          isBusy={false}
          isDisabled={false}
          isStarting={false}
          commands={[]}
          harness={harness}
        />
      </Theme>,
    );
    expect(composerHtml).not.toContain("Docker Sandboxes is not installed");

    const menuHtml = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]}>
        <OptionsMenuContent harness={harness} />
      </Theme>,
    );
    expect(menuHtml).toContain("Docker Sandboxes is not installed");
  });

  it("should render inline skeleton loading pills while background harness options probe is loading before session start", () => {
    const noop = () => {};
    const html = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]}>
        <AgentComposer
          value=""
          onChange={noop}
          onSubmit={noop}
          onStop={noop}
          agentLabel="Google Antigravity"
          status={null}
          isBusy={false}
          isDisabled={false}
          isStarting={false}
          commands={[]}
          harness={{
            agents: [claude],
            agentId: "claude",
            onAgentChange: noop,
            canSwitchAgent: true,
            modes: null,
            configOptions: [],
            isLoadingControls: true,
            usage: null,
            onSetMode: noop,
            onSetConfig: noop,
            speckitTools: { value: true, onChange: noop, isAvailable: true, isLocked: false },
          }}
        />
      </Theme>,
    );
    expect(html).toContain('aria-label="Loading harness options"');
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain("astryx-skeleton");
    expect(html).not.toContain('aria-label="Agent options"');
    expect(html.match(/class="astryx-skeleton/g)).toHaveLength(4);
  });

  it("should render interactive inline mode and model selectors before a session starts once background probe completes", () => {
    const noop = () => {};
    const html = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]}>
        <AgentComposer
          value=""
          onChange={noop}
          onSubmit={noop}
          onStop={noop}
          agentLabel="Google Antigravity"
          status={null}
          isBusy={false}
          isDisabled={false}
          isStarting={false}
          commands={[]}
          harness={{
            agents: [claude],
            agentId: "claude",
            onAgentChange: noop,
            canSwitchAgent: true,
            modes: {
              currentModeId: "auto",
              availableModes: [
                { id: "auto", name: "Auto" },
                { id: "plan", name: "Plan" },
              ],
            },
            configOptions: [
              {
                id: "model",
                name: "Model",
                category: "model",
                type: "select",
                currentValue: "gemini-4-neon",
                options: [
                  { value: "gemini-4-neon", name: "Gemini 4 Neon" },
                  { value: "gemini-4-hydrogen", name: "Gemini 4 Hydrogen" },
                ],
              },
            ],
            isLoadingControls: false,
            usage: null,
            onSetMode: noop,
            onSetConfig: noop,
            speckitTools: { value: true, onChange: noop, isAvailable: true, isLocked: false },
          }}
        />
      </Theme>,
    );
    expect(html).not.toContain('aria-label="Loading harness options"');
    expect(html).toContain("Auto");
    expect(html).toContain("Gemini 4 Neon");
    expect(html).toContain('aria-label="Agent options"');
  });

  it("should hide dependent controls behind a skeleton while keeping mode and model visible during model refinement", () => {
    const noop = () => {};
    const html = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]}>
        <AgentComposer
          value=""
          onChange={noop}
          onSubmit={noop}
          onStop={noop}
          agentLabel="Claude Code"
          status={null}
          isBusy={false}
          isDisabled={false}
          isStarting={false}
          commands={[]}
          harness={{
            agents: [claude],
            agentId: "claude",
            onAgentChange: noop,
            canSwitchAgent: true,
            modes: {
              currentModeId: "default",
              availableModes: [
                { id: "default", name: "Default" },
                { id: "plan", name: "Plan" },
              ],
            },
            configOptions: [
              {
                id: "model",
                name: "Model",
                category: "model",
                type: "select",
                currentValue: "haiku",
                options: [
                  { value: "opus", name: "Opus" },
                  { value: "haiku", name: "Haiku" },
                ],
              },
              {
                id: "effort",
                name: "Effort",
                category: "thought_level",
                type: "select",
                currentValue: "high",
                options: [
                  { value: "low", name: "Low" },
                  { value: "high", name: "High" },
                ],
              },
            ],
            isLoadingControls: false,
            isLoadingDependentControls: true,
            usage: null,
            onSetMode: noop,
            onSetConfig: noop,
            speckitTools: { value: true, onChange: noop, isAvailable: true, isLocked: false },
          }}
        />
      </Theme>,
    );
    expect(html).toContain("Haiku");
    expect(html).not.toContain("High");
    expect(html).toContain('aria-label="Loading model options"');
  });

  it("should swap an individual updating Mode or Effort control for an inline skeleton in an active session", () => {
    const noop = () => {};
    const baseHarness: ComposerHarness = {
      agents: [claude],
      agentId: "claude",
      onAgentChange: noop,
      canSwitchAgent: false,
      modes: {
        currentModeId: "default",
        availableModes: [
          { id: "default", name: "Default" },
          { id: "plan", name: "Plan" },
        ],
      },
      configOptions: [
        {
          id: "effort",
          name: "Effort",
          category: "thought_level",
          type: "select",
          currentValue: "high",
          options: [
            { value: "low", name: "Low" },
            { value: "high", name: "High" },
          ],
        },
        {
          id: "model",
          name: "Model",
          category: "model",
          type: "select",
          currentValue: "gemini-4-neon",
          options: [
            { value: "gemini-4-neon", name: "Gemini 4 Neon" },
            { value: "gemini-4-hydrogen", name: "Gemini 4 Hydrogen" },
          ],
        },
      ],
      usage: null,
      onSetMode: noop,
      onSetConfig: noop,
      speckitTools: { value: true, onChange: noop, isAvailable: true, isLocked: true },
    };

    const modeUpdatingHtml = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]}>
        <AgentComposer
          value=""
          onChange={noop}
          onSubmit={noop}
          onStop={noop}
          agentLabel="Google Antigravity"
          status="ready"
          isBusy={false}
          isDisabled={false}
          isStarting={false}
          commands={[]}
          harness={{ ...baseHarness, loadingControlKeys: new Set(["mode"]) }}
        />
      </Theme>,
    );
    expect(modeUpdatingHtml).toContain('aria-label="Updating mode"');
    expect(modeUpdatingHtml).toContain("astryx-skeleton");
    expect(modeUpdatingHtml).not.toContain(">Default<");
    expect(modeUpdatingHtml).toContain("High");
    expect(modeUpdatingHtml).toContain("Gemini 4 Neon");

    const effortUpdatingHtml = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]}>
        <AgentComposer
          value=""
          onChange={noop}
          onSubmit={noop}
          onStop={noop}
          agentLabel="Google Antigravity"
          status="ready"
          isBusy={false}
          isDisabled={false}
          isStarting={false}
          commands={[]}
          harness={{ ...baseHarness, loadingControlKeys: new Set(["effort"]) }}
        />
      </Theme>,
    );
    expect(effortUpdatingHtml).toContain('aria-label="Updating effort"');
    expect(effortUpdatingHtml).toContain("Default");
    expect(effortUpdatingHtml).not.toContain(">High<");
    expect(effortUpdatingHtml).toContain("Gemini 4 Neon");
  });

  it("should render skeletons for both Model and dependent options in place when switching Model in an active session", () => {
    const noop = () => {};
    const html = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]}>
        <AgentComposer
          value=""
          onChange={noop}
          onSubmit={noop}
          onStop={noop}
          agentLabel="Google Antigravity"
          status="ready"
          isBusy={false}
          isDisabled={false}
          isStarting={false}
          commands={[]}
          harness={{
            agents: [claude],
            agentId: "claude",
            onAgentChange: noop,
            canSwitchAgent: false,
            modes: {
              currentModeId: "default",
              availableModes: [
                { id: "default", name: "Default" },
                { id: "plan", name: "Plan" },
              ],
            },
            configOptions: [
              {
                id: "effort",
                name: "Effort",
                category: "thought_level",
                type: "select",
                currentValue: "high",
                options: [
                  { value: "low", name: "Low" },
                  { value: "high", name: "High" },
                ],
              },
              {
                id: "model",
                name: "Model",
                category: "model",
                type: "select",
                currentValue: "gemini-4-neon",
                options: [
                  { value: "gemini-4-neon", name: "Gemini 4 Neon" },
                  { value: "gemini-4-hydrogen", name: "Gemini 4 Hydrogen" },
                ],
              },
            ],
            isLoadingDependentControls: true,
            loadingControlKeys: new Set(["model"]),
            usage: null,
            onSetMode: noop,
            onSetConfig: noop,
            speckitTools: { value: true, onChange: noop, isAvailable: true, isLocked: true },
          }}
        />
      </Theme>,
    );

    expect(html).toContain("Default");
    expect(html).not.toContain("High");
    expect(html).not.toContain("Gemini 4 Neon");
    expect(html).toContain('aria-label="Loading model options"');
    expect(html).toContain('aria-label="Updating model"');
    // Dependent skeleton stays in the Effort slot before the Model skeleton so pills don't shift horizontally.
    expect(html.indexOf('aria-label="Loading model options"')).toBeLessThan(html.indexOf('aria-label="Updating model"'));
  });
});
