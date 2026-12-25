import { Theme } from "@astryxdesign/core/theme";
import type { GroupInfo, ProjectInfo } from "@speckit-studio/client/browser";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { defaultThemeSlug, themes } from "../../astryx-themes";
import { AgentComposer, type ComposerHarness } from "./agent-composer";
import { AgentLanding } from "./agent-landing";
import {
  buildProjectPickerOptions,
  ComposerProjectDrawer,
  parseProjectPickerValue,
} from "./composer-project-drawer";

function makeProject(id: string, path = `/workspace/${id}`): ProjectInfo {
  return {
    id,
    path,
    root: "/workspace",
    initialized: true,
    source: "registered",
  };
}

function makeGroup(id: string, name: string, memberCount = 2): GroupInfo {
  return {
    id,
    name,
    path: `/state/groups/${id}`,
    initialized: true,
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
    members: Array.from({ length: memberCount }, (_, idx) => ({
      alias: `repo-${idx + 1}`,
      path: `/state/groups/${id}/repo-${idx + 1}`,
      targetPath: `/workspace/repo-${idx + 1}`,
      projectId: `repo-${idx + 1}`,
      isStandaloneRegistered: true,
      health: "healthy" as const,
      hasSpecify: true,
      addedAt: "2026-12-01T00:00:00.000Z",
    })),
  };
}

const baseHarness: ComposerHarness = {
  agents: [
    {
      id: "agy",
      label: "Google Antigravity",
      description: "Antigravity harness",
      command: "agy",
      isAvailable: true,
    },
  ],
  agentId: "agy",
  onAgentChange: vi.fn(),
  canSwitchAgent: true,
  modes: null,
  configOptions: [],
  usage: null,
  onSetMode: vi.fn(),
  onSetConfig: vi.fn(),
  speckitTools: { value: true, onChange: vi.fn(), isAvailable: true, isLocked: false },
};

describe("ComposerProjectDrawer", () => {
  it("should build sectioned project and group options and parse selection values", () => {
    const projects = [makeProject("example-demo"), makeProject("speckit-studio")];
    const groups = [makeGroup("platform", "Platform Monorepo", 3)];

    const options = buildProjectPickerOptions(projects, groups);

    expect(options).toHaveLength(2);
    expect(options[0]).toMatchObject({
      type: "section",
      title: "Projects",
    });
    expect(options[1]).toMatchObject({
      type: "section",
      title: "Groups",
    });

    expect(parseProjectPickerValue("project:example-demo")).toEqual({ kind: "project", id: "example-demo" });
    expect(parseProjectPickerValue("group:platform")).toEqual({ kind: "group", id: "platform" });
    expect(parseProjectPickerValue("invalid")).toBeNull();
    expect(parseProjectPickerValue(null)).toBeNull();
  });

  it("should render inside AgentComposer's ChatComposerDrawer with placeholder and disable sending until a project is picked", () => {
    const html = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]}>
        <AgentComposer
          value="Help me write a spec"
          onChange={vi.fn()}
          onSubmit={vi.fn()}
          onStop={vi.fn()}
          agentLabel="Google Antigravity"
          status={null}
          isBusy={false}
          isDisabled={false}
          isStarting={false}
          isSubmitDisabled
          commands={[]}
          harness={baseHarness}
          drawer={
            <ComposerProjectDrawer
              projects={[makeProject("example-demo"), makeProject("speckit-studio")]}
              groups={[makeGroup("platform", "Platform Monorepo", 2)]}
              onSelectProject={vi.fn()}
              onSelectGroup={vi.fn()}
            />
          }
        />
      </Theme>,
    );

    expect(html).toContain("astryx-chat-composer-drawer");
    expect(html).toContain("Select a project…");
    expect(html).toContain("Choose a project to start chatting");
    // Send button is disabled while no project is selected, even with a non-empty draft.
    const findSendButton = (markup: string) =>
      [...markup.matchAll(/<button[^>]*>[\s\S]*?<\/button>/g)]
        .map((m) => m[0])
        .find((b) => /aria-label="Send\b/i.test(b));
    const disabledSend = findSendButton(html);
    expect(disabledSend).toBeDefined();
    expect(disabledSend).toContain('aria-disabled="true"');

    // Once a project is selected (isSubmitDisabled omitted/false), the same draft enables sending.
    const enabledHtml = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]}>
        <AgentComposer
          value="Help me write a spec"
          onChange={vi.fn()}
          onSubmit={vi.fn()}
          onStop={vi.fn()}
          agentLabel="Google Antigravity"
          status={null}
          isBusy={false}
          isDisabled={false}
          isStarting={false}
          commands={[]}
          harness={baseHarness}
        />
      </Theme>,
    );
    const enabledSend = findSendButton(enabledHtml);
    expect(enabledSend).toBeDefined();
    expect(enabledSend).not.toContain('aria-disabled="true"');
  });

  it("should render generic landing copy when no project is selected yet", () => {
    const html = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]}>
        <AgentLanding
          projectName={null}
          nextStepTitle="Start your first feature spec"
          suggestions={["/speckit.specify Define user stories, acceptance criteria, and edge cases"]}
          agentId="agy"
          agentLabel="Google Antigravity"
          onSuggestion={vi.fn()}
        />
      </Theme>,
    );

    expect(html).toContain("What are we building today?");
    expect(html).toContain("Select a project in the composer below or from the sidebar");
    expect(html).not.toContain("What are we building in ");
  });

  it("should display the staged project or group as selected with readiness text and lock selector during spin-up", () => {
    const projects = [makeProject("example-demo"), makeProject("speckit-studio")];
    const groups = [makeGroup("platform", "Platform Monorepo", 2)];

    const stagedProjectHtml = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]}>
        <ComposerProjectDrawer
          projects={projects}
          groups={groups}
          selectedTarget={{ kind: "project", id: "speckit-studio" }}
          statusText="Ready to chat in speckit-studio"
          onSelectProject={vi.fn()}
          onSelectGroup={vi.fn()}
        />
      </Theme>,
    );

    expect(stagedProjectHtml).toContain("speckit-studio");
    expect(stagedProjectHtml).toContain("Ready to chat in speckit-studio");
    expect(stagedProjectHtml).not.toContain("Select a project…");

    const stagedGroupHtml = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]}>
        <ComposerProjectDrawer
          projects={projects}
          groups={groups}
          selectedTarget={{ kind: "group", id: "platform" }}
          statusText="Ready to chat in Platform Monorepo"
          onSelectProject={vi.fn()}
          onSelectGroup={vi.fn()}
        />
      </Theme>,
    );

    expect(stagedGroupHtml).toContain("Platform Monorepo");
    expect(stagedGroupHtml).toContain("Ready to chat in Platform Monorepo");

    const spinningHtml = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]}>
        <ComposerProjectDrawer
          projects={projects}
          groups={groups}
          selectedTarget={{ kind: "project", id: "speckit-studio" }}
          isDisabled
          isSpinningUp
          statusText="Starting Google Antigravity…"
          onSelectProject={vi.fn()}
          onSelectGroup={vi.fn()}
        />
      </Theme>,
    );

    expect(spinningHtml).toContain("Starting Google Antigravity…");
    expect(spinningHtml).toContain('role="status"');
    expect(spinningHtml).toContain('aria-live="polite"');
    expect(spinningHtml).toContain("disabled");
  });
});
