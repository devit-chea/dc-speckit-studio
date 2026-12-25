import { Theme } from "@astryxdesign/core/theme";
import type { BrowserIdeClient } from "@speckit-studio/client/browser";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defaultThemeSlug, themes } from "../../../astryx-themes";
import { PANEL_VISIBILITY_PREFIX } from "../../../panel-shortcuts/panel-visibility-storage";
import type { AgentChatController } from "../../agent/use-agent-chat";
import { IdeAgentPanel } from "../ide-agent-panel";
import { IdeChangesPanel } from "../ide-changes-panel";
import { IdeExplorerPanel } from "../ide-explorer-panel";
import { IdePage } from "../ide-page";
import { buildScopeKey, describeScopeLabel } from "../use-ide-workspace";
import { buildPierreGitStatusEntries, formatBytes } from "../ide-helpers";

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (key: string) => map.get(key) ?? null,
    key: (index: number) => Array.from(map.keys())[index] ?? null,
    removeItem: (key: string) => {
      map.delete(key);
    },
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
  };
}

function renderWithTheme(node: React.ReactNode): string {
  return renderToStaticMarkup(
    <Theme theme={themes[defaultThemeSlug]} mode="dark">
      {node}
    </Theme>,
  );
}

describe("IDE Workspace state & Pierre mapping", () => {
  it("should build stable scope keys and human-readable labels for all comparison scopes", () => {
    expect(buildScopeKey("working", "all")).toBe("working:all");
    expect(buildScopeKey("working", "staged")).toBe("working:staged");
    expect(buildScopeKey("branch", "all", "main")).toBe("branch:main");
    expect(buildScopeKey("commit", "all", undefined, "a1b2c3d4")).toBe("commit:a1b2c3d4");

    expect(describeScopeLabel("working", "all")).toBe("Working changes");
    expect(describeScopeLabel("working", "staged")).toBe("Staged changes");
    expect(describeScopeLabel("branch", "all", "main")).toBe("Branch vs main");
    expect(describeScopeLabel("commit", "all", undefined, "a1b2c3d4e5f6")).toBe("Commit a1b2c3d");
  });

  it("should map change statuses to Pierre GitStatus entries and format file sizes", () => {
    const entries = buildPierreGitStatusEntries([
      { path: "a.ts", oldPath: null, status: "added", additions: 5, deletions: 0, isBinary: false, isStaged: true, isUnstaged: false },
      { path: "b.ts", oldPath: null, status: "untracked", additions: 2, deletions: 0, isBinary: false, isStaged: false, isUnstaged: true },
      { path: "c.ts", oldPath: "old.ts", status: "renamed", additions: 0, deletions: 0, isBinary: false, isStaged: true, isUnstaged: false },
      { path: "d.ts", oldPath: null, status: "conflicted", additions: 1, deletions: 1, isBinary: false, isStaged: false, isUnstaged: true },
    ]);
    expect(entries).toEqual([
      { path: "a.ts", status: "added" },
      { path: "b.ts", status: "untracked" },
      { path: "c.ts", status: "renamed" },
      { path: "d.ts", status: "modified" },
    ]);

    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(2048)).toBe("2.0 KB");
    expect(formatBytes(1_572_864)).toBe("1.50 MB");
  });
});

describe("IDE right-side Agent panel", () => {
  const prevStorage = globalThis.localStorage;
  const prevWindow = globalThis.window;
  let storage: Storage;

  beforeEach(() => {
    storage = createMemoryStorage();
    Object.assign(globalThis, { localStorage: storage, window: { localStorage: storage } });
  });

  afterEach(() => {
    Object.assign(globalThis, { localStorage: prevStorage, window: prevWindow });
  });

  const stubIdeClient = {
    getSnapshot: vi.fn(),
    getTree: vi.fn(),
    getChanges: vi.fn(),
    getFile: vi.fn(),
    getDiff: vi.fn(),
    search: vi.fn(),
  } as unknown as BrowserIdeClient;

  it("should collapse the right-side Agent panel by default in IdePage", () => {
    const html = renderWithTheme(
      <IdePage
        client={stubIdeClient}
        projectId="demo-app"
        routeState={{}}
        colorMode="dark"
        onToggleColorMode={vi.fn()}
        onSyncUrl={vi.fn()}
        onBackToProject={vi.fn()}
      />,
    );

    expect(html).toContain("Agent");
    expect(html).not.toContain("Collapse Agent panel");
    expect(html).not.toContain("Resize IDE Agent panel");
  });

  it("should render the right-side Agent panel when opened", () => {
    storage.setItem(`${PANEL_VISIBILITY_PREFIX}ide-agent`, "1");

    const html = renderWithTheme(
      <IdePage
        client={stubIdeClient}
        projectId="demo-app"
        routeState={{}}
        colorMode="dark"
        onToggleColorMode={vi.fn()}
        onSyncUrl={vi.fn()}
        onBackToProject={vi.fn()}
      />,
    );

    expect(html).toContain("Collapse Agent panel");
    expect(html).toContain("Resize IDE Agent panel");
    expect(html).toContain("demo-app Agent");
  });

  it("should render the Ask Agent prompt inside the right-side AgentComposer", () => {
    const draftPrompt = "Review note on `src/app.ts:L10-L12` (Working changes):\n\n```ts\nconst x = 1;\n```";
    const mockChat = {
      chats: {
        activeSession: null,
        activeSessionId: null,
        agents: [{ id: "codex", name: "Codex", isAvailable: true }],
        agentId: "codex",
        gatewayError: null,
        isCreating: false,
        refresh: vi.fn(),
      },
      live: {
        transcript: { items: [], commands: [], status: null, statusMessage: null, isBusy: false },
        isLoadingHistory: false,
        cancel: vi.fn(),
        respond: vi.fn(),
        respondQuestion: vi.fn(),
      },
      draft: draftPrompt,
      setDraft: vi.fn(),
      agentLabel: "Codex",
      hasConversation: false,
      isConnecting: false,
      pendingFirstTurn: null,
      error: null,
      isOffline: false,
      sessionBanner: null,
      isDisabled: false,
      sessionList: {
        sessions: [],
        activeId: null,
        busyIds: new Set(),
        unreadIds: new Set(),
        onSelect: vi.fn(),
        onDelete: vi.fn(),
      },
      harness: {
        agents: [{ id: "codex", name: "Codex", isAvailable: true }],
        agentId: "codex",
        onAgentChange: vi.fn(),
        canSwitchAgent: true,
        modes: null,
        configOptions: [],
        usage: null,
        onSetMode: vi.fn(),
        onSetConfig: vi.fn(),
        speckitTools: { value: true, onChange: vi.fn(), isAvailable: true, isLocked: false },
      },
      attachments: {
        images: [],
        error: null,
        vision: { isSupported: false, isUnknown: false, reason: null },
        onAddFiles: vi.fn(),
        onRemoveImage: vi.fn(),
      },
      submit: vi.fn(),
      startNewChat: vi.fn(),
      dismissError: vi.fn(),
    } as unknown as AgentChatController;

    const htmlWithDraft = renderWithTheme(
      <IdeAgentPanel
        projectId="demo-app"
        activeFile="src/app.ts"
        hasGateway
        chat={mockChat}
        fileMentions={[]}
        isReadonly={false}
        focusTrigger={0}
        onCollapse={vi.fn()}
      />,
    );

    const htmlEmpty = renderWithTheme(
      <IdeAgentPanel
        projectId="demo-app"
        activeFile="src/app.ts"
        hasGateway
        chat={{ ...mockChat, draft: "" } as unknown as AgentChatController}
        fileMentions={[]}
        isReadonly={false}
        focusTrigger={0}
        onCollapse={vi.fn()}
      />,
    );

    expect(htmlWithDraft).toContain("Collapse Agent panel");
    expect(htmlWithDraft).toContain("src/app.ts");
    // Send button becomes enabled when Ask Agent populates the composer draft
    const emptySendButton = htmlEmpty.match(/<button[^>]*astryx-chat-send-button[^>]*>/)?.[0] ?? "";
    const draftSendButton = htmlWithDraft.match(/<button[^>]*astryx-chat-send-button[^>]*>/)?.[0] ?? "";
    expect(emptySendButton).toMatch(/disabled|aria-disabled="true"/);
    expect(draftSendButton).not.toMatch(/disabled|aria-disabled="true"/);
  });
});

describe("IDE Explorer & Changes tree mount lifecycle", () => {
  it("should defer FileTree mount until paths load and render tree container once populated", () => {
    const loadingHtml = renderWithTheme(
      <IdeExplorerPanel
        tree={null}
        isLoading
        activeFile={null}
        flattenFolders
        includeIgnored={false}
        viewedSet={new Set()}
        colorMode="dark"
        onToggleFlatten={vi.fn()}
        onToggleIgnored={vi.fn()}
        onOpenFile={vi.fn()}
      />,
    );
    expect(loadingHtml).not.toContain("file-tree-container");

    const loadedHtml = renderWithTheme(
      <IdeExplorerPanel
        tree={{
          projectId: "demo-app",
          mode: "explorer",
          includeIgnored: false,
          paths: ["README.md", "src/index.ts"],
          totalFileCount: 2,
          isTruncated: false,
          changes: [],
          secretPaths: [],
          summary: { changedFileCount: 0, additions: 0, deletions: 0 },
        }}
        isLoading={false}
        activeFile="src/index.ts"
        flattenFolders
        includeIgnored={false}
        viewedSet={new Set()}
        colorMode="dark"
        onToggleFlatten={vi.fn()}
        onToggleIgnored={vi.fn()}
        onOpenFile={vi.fn()}
      />,
    );
    expect(loadedHtml).toContain("Explorer (2)");
    expect(loadedHtml).toContain("file-tree-container");

    const loadingChangesHtml = renderWithTheme(
      <IdeChangesPanel
        tree={null}
        isGitRepo
        isLoading
        activeFile={null}
        flattenFolders
        viewedSet={new Set()}
        colorMode="dark"
        onOpenDiff={vi.fn()}
      />,
    );
    expect(loadingChangesHtml).not.toContain("file-tree-container");

    const loadedChangesHtml = renderWithTheme(
      <IdeChangesPanel
        tree={{
          projectId: "demo-app",
          mode: "changes",
          includeIgnored: false,
          paths: ["src/index.ts"],
          totalFileCount: 1,
          isTruncated: false,
          changes: [
            {
              path: "src/index.ts",
              oldPath: null,
              status: "modified",
              additions: 3,
              deletions: 1,
              isBinary: false,
              isStaged: false,
              isUnstaged: true,
            },
          ],
          secretPaths: [],
          summary: { changedFileCount: 1, additions: 3, deletions: 1 },
        }}
        isGitRepo
        isLoading={false}
        activeFile={null}
        flattenFolders
        viewedSet={new Set()}
        colorMode="dark"
        onOpenDiff={vi.fn()}
      />,
    );
    expect(loadedChangesHtml).toContain("Changes (1)");
    expect(loadedChangesHtml).toContain("file-tree-container");
  });

  it("should apply color-scheme and Astryx surface overrides directly on file-tree-container for both light and dark modes", () => {
    const sampleTree = {
      projectId: "demo-app",
      mode: "explorer" as const,
      includeIgnored: false,
      paths: ["README.md"],
      totalFileCount: 1,
      isTruncated: false,
      changes: [],
      secretPaths: [],
      summary: { changedFileCount: 0, additions: 0, deletions: 0 },
    };

    const lightHtml = renderWithTheme(
      <IdeExplorerPanel
        tree={sampleTree}
        isLoading={false}
        activeFile={null}
        flattenFolders
        includeIgnored={false}
        viewedSet={new Set()}
        colorMode="light"
        onToggleFlatten={vi.fn()}
        onToggleIgnored={vi.fn()}
        onOpenFile={vi.fn()}
      />,
    );
    const darkHtml = renderWithTheme(
      <IdeExplorerPanel
        tree={sampleTree}
        isLoading={false}
        activeFile={null}
        flattenFolders
        includeIgnored={false}
        viewedSet={new Set()}
        colorMode="dark"
        onToggleFlatten={vi.fn()}
        onToggleIgnored={vi.fn()}
        onOpenFile={vi.fn()}
      />,
    );

    const lightHost = lightHtml.match(/<file-tree-container[^>]*>/)?.[0] ?? "";
    const darkHost = darkHtml.match(/<file-tree-container[^>]*>/)?.[0] ?? "";
    expect(lightHost).toContain("color-scheme:light");
    expect(lightHost).toContain("--trees-bg-override:var(--color-background-card)");
    expect(darkHost).toContain("color-scheme:dark");
    expect(darkHost).toContain("--trees-bg-override:var(--color-background-card)");
  });
});
