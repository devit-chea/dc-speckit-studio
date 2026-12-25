import { Theme } from "@astryxdesign/core/theme";
import type { BrowserSpecKitRestClient } from "@speckit-studio/client/browser";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AcpGatewayClient } from "../../acp/gateway-client";
import { defaultThemeSlug, themes } from "../../astryx-themes";
import { App, resolveCrossTabTokenSync, shouldBypassWorkspaceAuth } from "../../app";
import { saveToken } from "../../api";
import { AgentChatPage } from "./agent-chat-page";
import { writeActiveSessionId } from "./active-session-pointer";
import {
  buildComposerSteerItems,
  executeDeferredLandingSpinUp,
  pullPendingSteerToComposer,
  resolvePostSendDraft,
  shouldAutoSubmitQueuedSteer,
} from "./use-agent-chat";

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

describe("AgentChatPage uninitialized landing state", () => {
  const prevStorage = globalThis.localStorage;
  let storage: Storage;

  beforeEach(() => {
    storage = createMemoryStorage();
    Object.assign(globalThis, { localStorage: storage });
  });

  afterEach(() => {
    Object.assign(globalThis, { localStorage: prevStorage });
  });

  it("should render AgentLanding with Not started status and never initialize a session when sessionId is null", () => {
    // Even if localStorage has a remembered session from an earlier visit, plain project activation stays on landing.
    writeActiveSessionId(storage, "alpha", "s-previous");

    const gateway = {
      listAgents: vi.fn(),
      listSessions: vi.fn(),
      getSandboxRuntime: vi.fn(),
      createSession: vi.fn(),
      reopenSession: vi.fn(),
      streamEvents: vi.fn(),
      prompt: vi.fn(),
    } as unknown as AcpGatewayClient;

    const client = {} as BrowserSpecKitRestClient;

    const html = renderToStaticMarkup(
      createElement(Theme, {
        theme: themes[defaultThemeSlug],
        children: createElement(AgentChatPage, {
          client,
          gateway,
          chatWidth: "default",
          projectId: "alpha",
          sessionId: null,
          status: null,
          isStatusLoading: false,
          isReadonly: false,
          onRefreshStatus: vi.fn(),
        }),
      }),
    );

    expect(html).toContain("What are we building in alpha?");
    expect(html).toContain("Not started");
    expect(gateway.createSession).not.toHaveBeenCalled();
    expect(gateway.reopenSession).not.toHaveBeenCalled();
    expect(gateway.streamEvents).not.toHaveBeenCalled();
    expect(gateway.prompt).not.toHaveBeenCalled();
  });

  it("should not enter the Connecting bubble state when opening an existing conversation so emptyState loading spinner is preserved", () => {
    const gateway = {
      listAgents: vi.fn(),
      listSessions: vi.fn(),
      getSandboxRuntime: vi.fn(),
      createSession: vi.fn(),
      reopenSession: vi.fn(),
      streamEvents: vi.fn(),
      prompt: vi.fn(),
    } as unknown as AcpGatewayClient;

    const client = {} as BrowserSpecKitRestClient;

    const html = renderToStaticMarkup(
      createElement(Theme, {
        theme: themes[defaultThemeSlug],
        children: createElement(AgentChatPage, {
          client,
          gateway,
          chatWidth: "default",
          projectId: "alpha",
          sessionId: "s-existing",
          status: null,
          isStatusLoading: false,
          isReadonly: false,
          onRefreshStatus: vi.fn(),
        }),
      }),
    );

    // Before our fix, EMPTY_TRANSCRIPT.status === "starting" with a non-null sessionId set isConnecting=true,
    // which forced hasConversation=true and replaced ChatLayout's centered "Loading conversation…" spinner.
    expect(html).not.toContain("Connecting to");
    expect(html).toContain("Loading conversation…");
    expect(html).not.toContain("What are we building in alpha?");
  });

  it("should enable both text input and image attachment button before a session is initialized", () => {
    storage.setItem("speckit_studio_agent", "agy");

    const gateway = {
      listAgents: vi.fn(),
      listSessions: vi.fn(),
      getSandboxRuntime: vi.fn(),
      createSession: vi.fn(),
      reopenSession: vi.fn(),
      streamEvents: vi.fn(),
      prompt: vi.fn(),
    } as unknown as AcpGatewayClient;

    const client = {} as BrowserSpecKitRestClient;

    const html = renderToStaticMarkup(
      createElement(Theme, {
        theme: themes[defaultThemeSlug],
        children: createElement(AgentChatPage, {
          client,
          gateway,
          chatWidth: "default",
          projectId: "alpha",
          sessionId: null,
          status: null,
          isStatusLoading: false,
          isReadonly: false,
          onRefreshStatus: vi.fn(),
        }),
      }),
    );

    expect(html).toContain("Not started");
    expect(html).toContain('contentEditable="true"');
    const attachButton = html.match(/<button[^>]*aria-label="Attach images"[^>]*>/)?.[0];
    expect(attachButton).toBeDefined();
    expect(attachButton).not.toContain("disabled");
  });

  it("should keep image attachment button disabled in readonly mode even before session initialization", () => {
    storage.setItem("speckit_studio_agent", "agy");

    const gateway = {
      listAgents: vi.fn(),
      listSessions: vi.fn(),
      getSandboxRuntime: vi.fn(),
      createSession: vi.fn(),
      reopenSession: vi.fn(),
      streamEvents: vi.fn(),
      prompt: vi.fn(),
    } as unknown as AcpGatewayClient;

    const client = {} as BrowserSpecKitRestClient;

    const html = renderToStaticMarkup(
      createElement(Theme, {
        theme: themes[defaultThemeSlug],
        children: createElement(AgentChatPage, {
          client,
          gateway,
          chatWidth: "default",
          projectId: "alpha",
          sessionId: null,
          status: null,
          isStatusLoading: false,
          isReadonly: true,
          onRefreshStatus: vi.fn(),
        }),
      }),
    );

    const attachButton = html.match(/<button[^>]*aria-label="Attach images"[^>]*>/)?.[0];
    expect(attachButton).toBeDefined();
    expect(attachButton).toContain("disabled");
  });

  it("should keep the right-hand workspace sidebar hidden and display staged project context in deferred landing mode", () => {
    storage.setItem("speckit_studio_agent", "agy");

    const gateway = {
      listAgents: vi.fn(),
      listSessions: vi.fn(),
      getSandboxRuntime: vi.fn(),
      createSession: vi.fn(),
      reopenSession: vi.fn(),
      streamEvents: vi.fn(),
      prompt: vi.fn(),
    } as unknown as AcpGatewayClient;

    const client = {} as BrowserSpecKitRestClient;
    const projects = [
      { id: "alpha", path: "/workspace/alpha", root: "/workspace", initialized: true, source: "registered" as const },
      { id: "beta", path: "/workspace/beta", root: "/workspace", initialized: true, source: "registered" as const },
    ];

    // Unstaged landing: submit disabled, generic heading, no SpecCanvas right sidebar content
    const unstagedHtml = renderToStaticMarkup(
      createElement(Theme, {
        theme: themes[defaultThemeSlug],
        children: createElement(AgentChatPage, {
          client,
          gateway,
          chatWidth: "default",
          projectId: "alpha",
          isLandingMode: true,
          stagedWorkspace: null,
          availableProjects: projects,
          initialDraft: "Build a feature",
          sessionId: null,
          status: null,
          isStatusLoading: false,
          isReadonly: false,
          onRefreshStatus: vi.fn(),
        }),
      }),
    );

    expect(unstagedHtml).toContain("What are we building today?");
    expect(unstagedHtml).toContain("Select a project…");
    expect(unstagedHtml).toContain("Choose a project to start chatting");
    expect(unstagedHtml).not.toContain("Resize spec and agent panel");
    const unstagedSend = [...unstagedHtml.matchAll(/<button[^>]*>[\s\S]*?<\/button>/g)]
      .map((m) => m[0])
      .find((b) => /aria-label="Send\b/i.test(b));
    expect(unstagedSend).toContain('aria-disabled="true"');

    // Staged project on landing: stays on landing (no resize handle / no SpecCanvas mounted), shows staged project & enables submit
    const stagedHtml = renderToStaticMarkup(
      createElement(Theme, {
        theme: themes[defaultThemeSlug],
        children: createElement(AgentChatPage, {
          client,
          gateway,
          chatWidth: "default",
          projectId: "beta",
          isLandingMode: true,
          stagedWorkspace: { kind: "project", id: "beta" },
          availableProjects: projects,
          initialDraft: "Build a feature",
          sessionId: null,
          status: null,
          isStatusLoading: false,
          isReadonly: false,
          onRefreshStatus: vi.fn(),
        }),
      }),
    );

    expect(stagedHtml).toContain("What are we building in beta?");
    expect(stagedHtml).toContain("Ready to chat in beta");
    expect(stagedHtml).not.toContain("Resize spec and agent panel");
    const stagedSend = [...stagedHtml.matchAll(/<button[^>]*>[\s\S]*?<\/button>/g)]
      .map((m) => m[0])
      .find((b) => /aria-label="Send\b/i.test(b));
    expect(stagedSend).toBeDefined();
    expect(stagedSend).not.toContain('aria-disabled="true"');
    expect(gateway.createSession).not.toHaveBeenCalled();
  });

  it("should keep the collapsible right LayoutPanel mounted at zero chrome during landing and reveal SpecCanvas with enter wrapper once open", () => {
    storage.setItem("speckit_studio_agent", "agy");

    const gateway = {
      listAgents: vi.fn(),
      listSessions: vi.fn(),
      getSandboxRuntime: vi.fn(),
      createSession: vi.fn(),
      reopenSession: vi.fn(),
      streamEvents: vi.fn(),
      prompt: vi.fn(),
    } as unknown as AcpGatewayClient;

    const client = {} as BrowserSpecKitRestClient;

    const landingHtml = renderToStaticMarkup(
      createElement(Theme, {
        theme: themes[defaultThemeSlug],
        children: createElement(AgentChatPage, {
          client,
          gateway,
          chatWidth: "default",
          projectId: "beta",
          isLandingMode: true,
          stagedWorkspace: { kind: "project", id: "beta" },
          availableProjects: [
            { id: "beta", path: "/workspace/beta", root: "/workspace", initialized: true, source: "registered" as const },
          ],
          sessionId: null,
          status: null,
          isStatusLoading: false,
          isReadonly: false,
          onRefreshStatus: vi.fn(),
        }),
      }),
    );

    // LayoutPanel remains mounted in collapsed state so Astryx can smoothly glide it open on transition,
    // while right-edge chrome (ResizeHandle, reopen button, SpecCanvas content) stays hidden on #/.
    expect(landingHtml).toContain('aria-label="Spec, Agent &amp; Skills panel"');
    expect(landingHtml).not.toContain("Resize spec and agent panel");
    expect(landingHtml).not.toContain("Open workspace panel");
    expect(landingHtml).not.toContain("sk-spec-canvas-enter");

    // Once transitioned out of landing mode into the open project session, SpecCanvas mounts inside the enter wrapper alongside ResizeHandle.
    const openSessionHtml = renderToStaticMarkup(
      createElement(Theme, {
        theme: themes[defaultThemeSlug],
        children: createElement(AgentChatPage, {
          client,
          gateway,
          chatWidth: "default",
          projectId: "beta",
          isLandingMode: false,
          sessionId: "sess-42",
          status: null,
          isStatusLoading: false,
          isReadonly: false,
          onRefreshStatus: vi.fn(),
        }),
      }),
    );

    expect(openSessionHtml).toContain('aria-label="Spec, Agent &amp; Skills panel"');
    expect(openSessionHtml).toContain("Resize spec and agent panel");
    expect(openSessionHtml).toContain("sk-spec-canvas-enter");
    expect(openSessionHtml).not.toContain("Select a project…");
  });

  it("should render the right-hand workspace sidebar immediately without the landing picker for direct project and group navigation", () => {
    storage.setItem("speckit_studio_agent", "agy");

    const gateway = {
      listAgents: vi.fn(),
      listSessions: vi.fn(),
      getSandboxRuntime: vi.fn(),
      createSession: vi.fn(),
      reopenSession: vi.fn(),
      streamEvents: vi.fn(),
      prompt: vi.fn(),
    } as unknown as AcpGatewayClient;

    const client = {} as BrowserSpecKitRestClient;

    const directProjectHtml = renderToStaticMarkup(
      createElement(Theme, {
        theme: themes[defaultThemeSlug],
        children: createElement(AgentChatPage, {
          client,
          gateway,
          chatWidth: "default",
          projectId: "alpha",
          sessionId: null,
          status: null,
          isStatusLoading: false,
          isReadonly: false,
          onRefreshStatus: vi.fn(),
        }),
      }),
    );

    expect(directProjectHtml).toContain("What are we building in alpha?");
    expect(directProjectHtml).toContain("Resize spec and agent panel");
    expect(directProjectHtml).toContain("sk-spec-canvas-enter");
    expect(directProjectHtml).not.toContain("Select a project…");
    expect(directProjectHtml).not.toContain("Choose a project to start chatting");
  });

  it("should float the reopen trigger inside main content without reserving a collapsed right-sidebar strip", () => {
    storage.setItem("speckit_studio_agent", "agy");
    storage.setItem("speckit-studio:panel-open:agent-spec-canvas", "0");
    vi.stubGlobal("window", { localStorage: storage });

    try {
      const gateway = {
        listAgents: vi.fn(),
        listSessions: vi.fn(),
        getSandboxRuntime: vi.fn(),
        createSession: vi.fn(),
        reopenSession: vi.fn(),
        streamEvents: vi.fn(),
        prompt: vi.fn(),
      } as unknown as AcpGatewayClient;

      const client = {} as BrowserSpecKitRestClient;

      const collapsedHtml = renderToStaticMarkup(
        createElement(Theme, {
          theme: themes[defaultThemeSlug],
          children: createElement(AgentChatPage, {
            client,
            gateway,
            chatWidth: "default",
            projectId: "alpha",
            sessionId: "sess-42",
            status: null,
            isStatusLoading: false,
            isReadonly: false,
            onRefreshStatus: vi.fn(),
          }),
        }),
      );

      const floatIdx = collapsedHtml.indexOf("sk-chat-panel-float");
      const openBtnIdx = collapsedHtml.indexOf("Open workspace panel");
      const resizeIdx = collapsedHtml.indexOf("Resize spec and agent panel");
      const panelIdx = collapsedHtml.indexOf('aria-label="Spec, Agent &amp; Skills panel"');

      expect(floatIdx).toBeGreaterThan(-1);
      expect(openBtnIdx).toBeGreaterThan(floatIdx);
      // Reopen control lives inside the main content overlay, before the right-hand end slot.
      expect(openBtnIdx).toBeLessThan(resizeIdx);
      expect(resizeIdx).toBeLessThan(panelIdx);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("executeDeferredLandingSpinUp", () => {
  const target = { kind: "project" as const, id: "beta" };
  const fakeSession = { id: "sess-42", projectId: "beta" } as const;

  it("should wait for both session creation and initial prompt acceptance before committing the transition", async () => {
    const events: string[] = [];
    const result = await executeDeferredLandingSpinUp({
      target,
      startDeferredSession: async () => {
        events.push("createSession");
        return fakeSession as never;
      },
      sendInitialPrompt: async (sessionId) => {
        events.push(`prompt:${sessionId}`);
      },
      cleanupUnusedSession: async (sessionId) => {
        events.push(`cleanup:${sessionId}`);
      },
      isCancelled: () => false,
      onSpinUpStart: () => events.push("start"),
      onSpinUpFailure: (err) => events.push(`fail:${err}`),
      onSpinUpCommit: (session, commitTarget) => events.push(`commit:${commitTarget.kind}:${commitTarget.id}:${session.id}`),
      onSpinUpFinally: () => events.push("finally"),
    });

    expect(result).toEqual({ status: "committed", sessionId: "sess-42" });
    expect(events).toEqual(["start", "createSession", "prompt:sess-42", "commit:project:beta:sess-42", "finally"]);
  });

  it("should reject unavailable workspaces before starting a session and preserve draft state", async () => {
    const startDeferredSession = vi.fn();
    const onSpinUpCommit = vi.fn();
    const onSpinUpFailure = vi.fn();

    const result = await executeDeferredLandingSpinUp({
      target,
      validateBeforeSpinUp: () => "Selected project is no longer registered.",
      startDeferredSession,
      sendInitialPrompt: vi.fn(),
      cleanupUnusedSession: vi.fn(),
      isCancelled: () => false,
      onSpinUpStart: vi.fn(),
      onSpinUpFailure,
      onSpinUpCommit,
      onSpinUpFinally: vi.fn(),
    });

    expect(result).toEqual({ status: "failed", error: "Selected project is no longer registered." });
    expect(startDeferredSession).not.toHaveBeenCalled();
    expect(onSpinUpCommit).not.toHaveBeenCalled();
    expect(onSpinUpFailure).toHaveBeenCalledWith("Selected project is no longer registered.");
  });

  it("should clean up the unused 0-turn session and skip transition commit when initial prompt delivery fails", async () => {
    const cleanupUnusedSession = vi.fn(async () => {});
    const onSpinUpCommit = vi.fn();
    const onSpinUpFailure = vi.fn();
    const onSpinUpFinally = vi.fn();

    const result = await executeDeferredLandingSpinUp({
      target,
      startDeferredSession: async () => fakeSession as never,
      sendInitialPrompt: async () => {
        throw new Error("Agent prompt timed out");
      },
      cleanupUnusedSession,
      isCancelled: () => false,
      onSpinUpStart: vi.fn(),
      onSpinUpFailure,
      onSpinUpCommit,
      onSpinUpFinally,
    });

    expect(result).toEqual({ status: "failed", error: "Agent prompt timed out" });
    expect(cleanupUnusedSession).toHaveBeenCalledWith("sess-42");
    expect(onSpinUpCommit).not.toHaveBeenCalled();
    expect(onSpinUpFailure).toHaveBeenCalledWith("Agent prompt timed out");
    expect(onSpinUpFinally).toHaveBeenCalledTimes(1);
  });

  it("should stay on landing without committing when createSession fails", async () => {
    const sendInitialPrompt = vi.fn();
    const onSpinUpCommit = vi.fn();
    const onSpinUpFailure = vi.fn();

    const result = await executeDeferredLandingSpinUp({
      target,
      startDeferredSession: async () => null,
      sendInitialPrompt,
      cleanupUnusedSession: vi.fn(),
      isCancelled: () => false,
      onSpinUpStart: vi.fn(),
      onSpinUpFailure,
      onSpinUpCommit,
      onSpinUpFinally: vi.fn(),
    });

    expect(result).toEqual({ status: "failed", error: null });
    expect(sendInitialPrompt).not.toHaveBeenCalled();
    expect(onSpinUpCommit).not.toHaveBeenCalled();
    expect(onSpinUpFailure).toHaveBeenCalledWith(null);
  });

  it("should cancel transition commit without hijacking navigation when user navigated away mid-spin-up", async () => {
    let navigatedAway = false;
    const onSpinUpCommit = vi.fn();
    const onSpinUpFinally = vi.fn();

    const result = await executeDeferredLandingSpinUp({
      target,
      startDeferredSession: async () => fakeSession as never,
      sendInitialPrompt: async () => {
        navigatedAway = true;
      },
      cleanupUnusedSession: vi.fn(),
      isCancelled: () => navigatedAway,
      onSpinUpStart: vi.fn(),
      onSpinUpFailure: vi.fn(),
      onSpinUpCommit,
      onSpinUpFinally,
    });

    expect(result).toEqual({ status: "cancelled" });
    expect(onSpinUpCommit).not.toHaveBeenCalled();
    expect(onSpinUpFinally).toHaveBeenCalledTimes(1);
  });
});

describe("App initial refresh render", () => {
  const prevLocalStorage = globalThis.localStorage;
  const prevSessionStorage = globalThis.sessionStorage;
  const prevWindow = globalThis.window;

  beforeEach(() => {
    const local = createMemoryStorage();
    const session = createMemoryStorage();
    Object.assign(globalThis, {
      localStorage: local,
      sessionStorage: session,
      window: {
        location: { hash: "#/projects/alpha/sessions/s-existing" },
        matchMedia: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }),
        addEventListener: () => {},
        removeEventListener: () => {},
        history: { replaceState: () => {} },
      },
    });
    saveToken("test-token");
  });

  afterEach(() => {
    Object.assign(globalThis, {
      localStorage: prevLocalStorage,
      sessionStorage: prevSessionStorage,
      window: prevWindow,
    });
  });

  it("should render the server loading screen on first paint when refreshing a session URL instead of flashing AgentLanding", () => {
    const html = renderToStaticMarkup(createElement(App));

    expect(html).toContain("Connecting to speckit-rest…");
    expect(html).not.toContain("What are we building in alpha?");
    expect(html).not.toContain("No project selected");
  });

  it("should render the server loading screen on first paint when refreshing a group session URL", () => {
    window.location.hash = "#/groups/team/sessions/s-existing";
    const html = renderToStaticMarkup(createElement(App));

    expect(html).toContain("Connecting to speckit-rest…");
    expect(html).not.toContain("No project selected");
    expect(html).not.toContain("What are we building");
  });

  it("should hydrate a browser-wide token from localStorage on first paint even when sessionStorage is empty", () => {
    globalThis.sessionStorage.clear();
    globalThis.localStorage.setItem("speckit_studio_token", "browser-wide-token");
    window.location.hash = "#/projects/alpha/sessions/s-existing";

    const html = renderToStaticMarkup(createElement(App));

    expect(html).toContain("Connecting to speckit-rest…");
    expect(html).not.toContain("Connect your speckit-rest server");
    expect(html).not.toContain("Sign in with API key");
  });

  it("should render the standalone LoginPage when browser-wide token storage is empty", () => {
    globalThis.localStorage.clear();
    globalThis.sessionStorage.clear();
    window.location.hash = "#/projects/alpha";

    const html = renderToStaticMarkup(createElement(App));

    expect(html).toContain("Sign in with API key");
    expect(html).not.toContain("Connecting to speckit-rest…");
  });

  it("should keep public #/share/* routes isolated from browser-wide workspace token state", () => {
    globalThis.localStorage.setItem("speckit_studio_token", "workspace-secret-token");
    window.location.hash = "#/share/fs_public_share_token_1234567890";

    const html = renderToStaticMarkup(createElement(App));

    expect(html).not.toContain("Connecting to speckit-rest…");
    expect(html).not.toContain("workspace-secret-token");
    expect(globalThis.localStorage.getItem("speckit_studio_token")).toBe("workspace-secret-token");
  });

  it("should resolve cross-tab token transitions and bypass sync on public #/share/* routes", () => {
    expect(
      resolveCrossTabTokenSync({
        prevToken: "",
        nextToken: "token-from-tab-a",
        isShareRoute: false,
        isSettingsOpen: true,
        settingsSection: "connection",
      }),
    ).toEqual({
      shouldApply: true,
      token: "token-from-tab-a",
      closeSettings: true,
      clearConnectionError: true,
    });

    expect(
      resolveCrossTabTokenSync({
        prevToken: "token-1",
        nextToken: "token-2",
        isShareRoute: false,
        isSettingsOpen: true,
        settingsSection: "connection",
      }),
    ).toEqual({
      shouldApply: true,
      token: "token-2",
      closeSettings: false,
      clearConnectionError: true,
    });

    expect(
      resolveCrossTabTokenSync({
        prevToken: "token-1",
        nextToken: "",
        isShareRoute: false,
        isSettingsOpen: false,
        settingsSection: "appearance",
      }),
    ).toEqual({
      shouldApply: true,
      token: "",
      closeSettings: false,
      clearConnectionError: true,
    });

    expect(shouldBypassWorkspaceAuth({ page: "share", token: "fs_abc" })).toBe(true);
    expect(
      resolveCrossTabTokenSync({
        prevToken: "",
        nextToken: "token-from-tab-a",
        isShareRoute: true,
        isSettingsOpen: false,
        settingsSection: "connection",
      }),
    ).toEqual({
      shouldApply: false,
      token: "",
      closeSettings: false,
      clearConnectionError: false,
    });
  });

  it("should restore cleared drafts on rejected steering sends and preserve new typing when accepted", () => {
    // Enter cleared the input synchronously, then gateway rejected steering -> restore exact rawDraft
    expect(
      resolvePostSendDraft({
        currentDraft: "",
        rawDraft: "Focus on API layer",
        trimmedText: "Focus on API layer",
        accepted: false,
      }),
    ).toEqual({ shouldUpdateDraft: true, nextDraft: "Focus on API layer" });

    // Button click failed -> draft is still in input, do not clobber
    expect(
      resolvePostSendDraft({
        currentDraft: "Focus on API layer",
        rawDraft: "Focus on API layer",
        trimmedText: "Focus on API layer",
        accepted: false,
      }),
    ).toEqual({ shouldUpdateDraft: false, nextDraft: "Focus on API layer" });

    // Button click succeeded -> clear draft
    expect(
      resolvePostSendDraft({
        currentDraft: "Focus on API layer",
        rawDraft: "Focus on API layer",
        trimmedText: "Focus on API layer",
        accepted: true,
      }),
    ).toEqual({ shouldUpdateDraft: true, nextDraft: "" });

    // Enter cleared input and user already began typing a follow-up before ack resolved -> keep new typing
    expect(
      resolvePostSendDraft({
        currentDraft: "Second steer",
        rawDraft: "First steer",
        trimmedText: "First steer",
        accepted: true,
      }),
    ).toEqual({ shouldUpdateDraft: false, nextDraft: "Second steer" });
  });

  it("should map queued steering drawer entries and auto-submit the next queued item only after a normal turn end", () => {
    expect(buildComposerSteerItems([])).toEqual([]);
    const queued = [
      {
        id: "pending-steer-1",
        rawText: "Skip docs",
        wireText: "Skip docs",
        stagedImages: [],
        at: "2026-12-18T10:00:02Z",
        status: "pending" as const,
        error: null,
      },
      {
        id: "pending-steer-2",
        rawText: "Run tests",
        wireText: "Run tests",
        stagedImages: [],
        at: "2026-12-18T10:00:03Z",
        status: "pending" as const,
        error: null,
      },
    ];
    expect(buildComposerSteerItems(queued)).toEqual([
      {
        id: "pending-steer-1",
        text: "Skip docs",
        imageCount: 0,
        at: "2026-12-18T10:00:02Z",
        status: "pending",
        error: null,
      },
      {
        id: "pending-steer-2",
        text: "Run tests",
        imageCount: 0,
        at: "2026-12-18T10:00:03Z",
        status: "pending",
        error: null,
      },
    ]);

    // Turn finished normally (end_turn) -> auto-submits first queued item
    expect(
      shouldAutoSubmitQueuedSteer({
        wasBusy: true,
        isBusy: false,
        status: "ready",
        lastStopReason: "end_turn",
        isReadonly: false,
        isEnded: false,
        pendingSteers: queued,
      })?.id,
    ).toBe("pending-steer-1");

    // Turn was cancelled by the user -> keep queued items safely in drawer without auto-submitting
    expect(
      shouldAutoSubmitQueuedSteer({
        wasBusy: true,
        isBusy: false,
        status: "ready",
        lastStopReason: "cancelled",
        isReadonly: false,
        isEnded: false,
        pendingSteers: queued,
      }),
    ).toBeNull();
  });

  it("should pull a queued steering item (text and staged images) back into the composer for editing without losing an existing draft", () => {
    const imgA = {
      id: "img-a",
      name: "before.png",
      mimeType: "image/png" as const,
      byteSize: 120,
      data: "aGVsbG8=",
      previewUrl: "blob:before",
    };
    const imgB = {
      id: "img-b",
      name: "draft.png",
      mimeType: "image/png" as const,
      byteSize: 240,
      data: "d29ybGQ=",
      previewUrl: "blob:draft",
    };
    const queued = [
      {
        id: "pending-steer-1",
        rawText: "Use this mockup",
        wireText: "[ctx] Use this mockup",
        stagedImages: [imgA],
        at: "2026-12-18T10:00:02Z",
        status: "pending" as const,
        error: "Session busy",
      },
      {
        id: "pending-steer-2",
        rawText: "Already sending",
        wireText: "[ctx] Already sending",
        stagedImages: [],
        at: "2026-12-18T10:00:03Z",
        status: "submitting" as const,
        error: null,
      },
    ];

    // Empty composer: removes item from queue and returns its text + staged images cleanly to composer
    const pulledIntoEmpty = pullPendingSteerToComposer({
      entryId: "pending-steer-1",
      pendingSteers: queued,
      currentDraft: "",
      currentImages: [],
      transformPrompt: (t) => `[ctx] ${t}`,
      createEntryId: () => "pending-steer-3",
      nowIso: "2026-12-18T10:00:04Z",
    });
    expect(pulledIntoEmpty.found).toBe(true);
    expect(pulledIntoEmpty.nextDraft).toBe("Use this mockup");
    expect(pulledIntoEmpty.nextImages).toEqual([imgA]);
    expect(pulledIntoEmpty.nextPendingSteers.map((item) => item.id)).toEqual(["pending-steer-2"]);

    // Non-empty composer: preserves existing draft text + staged images in the queue so nothing is lost
    const pulledWithExistingDraft = pullPendingSteerToComposer({
      entryId: "pending-steer-1",
      pendingSteers: queued,
      currentDraft: "  Another follow-up  ",
      currentImages: [imgB],
      transformPrompt: (t) => `[ctx] ${t}`,
      createEntryId: () => "pending-steer-3",
      nowIso: "2026-12-18T10:00:05Z",
    });
    expect(pulledWithExistingDraft.found).toBe(true);
    expect(pulledWithExistingDraft.nextDraft).toBe("Use this mockup");
    expect(pulledWithExistingDraft.nextImages).toEqual([imgA]);
    expect(pulledWithExistingDraft.nextPendingSteers).toEqual([
      queued[1],
      {
        id: "pending-steer-3",
        rawText: "Another follow-up",
        wireText: "[ctx] Another follow-up",
        stagedImages: [imgB],
        at: "2026-12-18T10:00:05Z",
        status: "pending",
        error: null,
      },
    ]);

    // Submitting item cannot be pulled back into the composer
    const submittingAttempt = pullPendingSteerToComposer({
      entryId: "pending-steer-2",
      pendingSteers: queued,
      currentDraft: "Keep me",
      currentImages: [imgB],
      createEntryId: () => "pending-steer-4",
      nowIso: "2026-12-18T10:00:06Z",
    });
    expect(submittingAttempt.found).toBe(false);
    expect(submittingAttempt.nextDraft).toBe("Keep me");
    expect(submittingAttempt.nextImages).toEqual([imgB]);
    expect(submittingAttempt.nextPendingSteers).toEqual(queued);
  });
});
