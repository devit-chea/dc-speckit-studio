import { Theme } from "@astryxdesign/core/theme";
import type { DelegatedTaskResult } from "@speckit-studio/contracts/acp";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { NativeSubagentRecord } from "../../acp/native-subagents";
import { defaultThemeSlug, themes } from "../../astryx-themes";
import { DelegatedChildPane } from "./delegated-child-pane";
import {
  DelegatedTasksPanel,
  formatElapsedDuration,
  stripMarkdownPreview,
  type DelegatedTasksPanelProps,
} from "./delegated-tasks-panel";
import { NativeSubagentPane } from "./native-subagent-pane";

function renderPanel(props: DelegatedTasksPanelProps): string {
  return renderToStaticMarkup(
    <Theme theme={themes[defaultThemeSlug]}>
      <DelegatedTasksPanel {...props} />
    </Theme>,
  );
}

function makeTask(overrides: Partial<DelegatedTaskResult> = {}): DelegatedTaskResult {
  return {
    taskId: "task-1",
    parentSessionId: "parent-1",
    childSessionId: "child-1",
    projectId: "demo",
    agentId: "claude",
    agentLabel: "Claude Code",
    title: "Refactor auth middleware",
    role: "review",
    status: "running",
    workState: "working",
    summary: null,
    error: null,
    createdAt: "2026-12-19T00:00:00.000Z",
    completedAt: null,
    ...overrides,
  };
}

function makeNative(overrides: Partial<NativeSubagentRecord> = {}): NativeSubagentRecord {
  return {
    id: "native:tc-1",
    source: "tool_call",
    agentId: "claude",
    agentLabel: "Claude Code",
    title: "Explore schema files",
    role: "Explore",
    model: "haiku",
    prompt: "Find all Drizzle table definitions.",
    output: "Found 4 schema files under `src/db/`.",
    error: null,
    status: "completed",
    createdAt: "2026-12-19T00:00:05.000Z",
    completedAt: "2026-12-19T00:00:14.000Z",
    durationMs: 9_000,
    ...overrides,
  };
}

describe("DelegatedTasksPanel helpers", () => {
  it("strips markdown syntax cleanly for single-line previews", () => {
    expect(stripMarkdownPreview("## Summary\nFixed **auth** in `middleware.ts` [link](https://example.com)")).toBe(
      "Summary Fixed auth in middleware.ts link",
    );
  });

  it("formats elapsed durations across seconds and minutes", () => {
    const start = "2026-12-19T00:00:00.000Z";
    expect(formatElapsedDuration(start, "2026-12-19T00:00:42.000Z")).toBe("42s");
    expect(formatElapsedDuration(start, "2026-12-19T00:02:15.000Z")).toBe("2m 15s");
  });
});

describe("DelegatedTasksPanel", () => {
  it("renders empty state when there are no delegated tasks", () => {
    const html = renderPanel({
      tasks: [],
      onInspectChild: vi.fn(),
      onOpenInMain: vi.fn(),
      onCancelTask: vi.fn(),
    });
    expect(html).toContain("No subagents yet");
  });

  it("renders active and completed tasks with harness labels, role badges, previews, footer summary, and action controls", () => {
    const active = makeTask({ taskId: "task-active", childSessionId: "child-active" });
    const done = makeTask({
      taskId: "task-done",
      childSessionId: "child-done",
      agentId: "opencode",
      agentLabel: "OpenCode",
      title: "Run unit tests",
      role: "test",
      status: "completed",
      workState: "result_available",
      summary: "**All 42 tests passed** in `auth.test.ts`.",
      completedAt: "2026-12-19T00:00:18.000Z",
    });

    const html = renderPanel({
      tasks: [done, active],
      selectedChildSessionId: "child-active",
      onInspectChild: vi.fn(),
      onOpenInMain: vi.fn(),
      onCancelTask: vi.fn(),
    });

    expect(html).toContain("1 running · 1 completed · 2 subagents");
    expect(html).toContain("Refactor auth middleware");
    expect(html).toContain("Run unit tests");
    expect(html).toContain("Claude Code");
    expect(html).toContain("OpenCode");
    expect(html).toContain("All 42 tests passed in auth.test.ts.");
    expect(html).toContain("Completed");
    expect(html).toContain("review");
    expect(html).toContain("test");
    expect(html).toContain('data-testid="delegated-task-row-task-active"');
    expect(html).toContain('data-selected="true"');
    expect(html).toContain('aria-label="Claude Code running"');
    expect(html).not.toContain(">Claude Code running<");
    expect(html).toContain('aria-label="Stop Refactor auth middleware"');
    expect(html).toContain('aria-label="Open Run unit tests in main chat"');
    // Active task appears before completed task in sorted order.
    expect(html.indexOf("Refactor auth middleware")).toBeLessThan(html.indexOf("Run unit tests"));
  });

  it("renders provider-native subagents alongside delegated tasks in the unified list", () => {
    const delegated = makeTask({
      taskId: "task-1",
      status: "completed",
      workState: "result_available",
      completedAt: "2026-12-19T00:00:10.000Z",
    });
    const nativeRunning = makeNative({
      id: "native:tc-run",
      title: "Inspect middleware",
      status: "running",
      completedAt: null,
      durationMs: null,
      output: null,
    });

    const html = renderPanel({
      tasks: [delegated],
      nativeSubagents: [nativeRunning],
      selectedNativeSubagentId: "native:tc-run",
      onInspectChild: vi.fn(),
      onInspectNative: vi.fn(),
      onOpenInMain: vi.fn(),
      onCancelTask: vi.fn(),
    });

    expect(html).toContain("1 running · 1 completed · 2 subagents");
    expect(html).toContain('data-testid="native-subagent-row-native:tc-run"');
    expect(html).toContain("Inspect middleware");
    expect(html).toContain("Explore");
    expect(html).toContain("haiku");
    // Running native subagent sorts above completed delegated task
    expect(html.indexOf("Inspect middleware")).toBeLessThan(html.indexOf("Refactor auth middleware"));
  });

  it("renders NativeSubagentPane with header, prompt, output, and read-only footer", () => {
    const html = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]}>
        <NativeSubagentPane
          subagent={makeNative()}
          onBackToSubagents={vi.fn()}
          onClose={vi.fn()}
        />
      </Theme>,
    );

    expect(html).toContain('data-testid="native-subagent-pane"');
    expect(html).toContain("Explore schema files");
    expect(html).toContain("Completed · 9s");
    expect(html).toContain("Find all Drizzle table definitions.");
    expect(html).toContain("Found 4 schema files under");
    expect(html).toContain("Runs inside Claude Code · Read-only");
  });

  it("renders DelegatedChildPane with a compact interactive AgentComposer for follow-up messages", () => {
    const html = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]}>
        <DelegatedChildPane
          gateway={{} as never}
          childSessionId="child-1"
          childSummary={{
            id: "child-1",
            projectId: "demo",
            parentSessionId: "parent-1",
            agentId: "claude",
            agentLabel: "Claude Code",
            title: "Tests and security review",
            titleSource: "generated",
            status: "ready",
            isBusy: false,
            pendingPermissions: 0,
            isLive: true,
            runId: "run-1",
            turnCount: 1,
            createdAt: "2026-12-19T00:00:00.000Z",
            lastActivityAt: "2026-12-19T00:00:41.000Z",
            isArchived: false,
            cwd: "/workspace/demo",
            reopen: "resume",
            hasSpeckitTools: true,
            endReason: null,
            agentInfo: null,
          }}
          task={makeTask({
            title: "Tests and security review",
            status: "completed",
            workState: "result_available",
            completedAt: "2026-12-19T00:00:41.000Z",
          })}
          mentions={[
            {
              label: "spec.md",
              path: "specs/001/spec.md",
              group: "001",
              kind: "feature",
              isOpenDoc: false,
            },
          ]}
          isReadonly={false}
          onBackToSubagents={vi.fn()}
          onOpenInMain={vi.fn()}
          onCancelTask={vi.fn()}
          onClose={vi.fn()}
        />
      </Theme>,
    );

    expect(html).toContain('data-testid="delegated-child-pane"');
    expect(html).toContain("Tests and security review");
    expect(html).toContain("Completed · 41s");
    expect(html).toContain('class="sk-delegated-child-pane-composer"');
    expect(html).toContain("Ask Claude Code (/ commands, @ files)");
    expect(html).toContain('aria-label="Attach images"');
  });
});
