import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Theme } from "@astryxdesign/core/theme";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { defaultThemeSlug, themes } from "../../astryx-themes";
import { createComposerDraftStore } from "@speckit-studio/agent-chat-ui";
import {
  AgentComposer,
  shouldCancelTurnOnEscape,
  type ComposerAttachments,
  type ComposerHarness,
} from "./agent-composer";

const COMPONENTS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function makeHarness(overrides: Partial<ComposerHarness> = {}): ComposerHarness {
  return {
    agents: [
      { id: "agy", label: "Google Antigravity", description: "agy acp", command: "agy", isAvailable: true, supportsSteering: true },
      { id: "claude", label: "Claude Code", description: "claude", command: "claude-agent-acp", isAvailable: true },
    ],
    agentId: "agy",
    onAgentChange: vi.fn(),
    canSwitchAgent: false,
    modes: null,
    configOptions: [],
    usage: null,
    onSetMode: vi.fn(),
    onSetConfig: vi.fn(),
    speckitTools: { value: true, onChange: vi.fn(), isAvailable: true, isLocked: true },
    ...overrides,
  };
}

function makeAttachments(overrides: Partial<ComposerAttachments> = {}): ComposerAttachments {
  return {
    images: [],
    error: null,
    vision: { agentSupportsImages: true, modelSupport: "supported", isSupported: true, reason: null },
    onAddFiles: vi.fn(),
    onRemoveImage: vi.fn(),
    ...overrides,
  };
}

function renderComposer(props: Partial<Parameters<typeof AgentComposer>[0]> = {}) {
  return renderToStaticMarkup(
    createElement(Theme, {
      theme: themes[defaultThemeSlug],
      children: createElement(AgentComposer, {
        draftStore: createComposerDraftStore(""),
        onSubmit: vi.fn(),
        onStop: vi.fn(),
        agentLabel: "Google Antigravity",
        status: "ready",
        isBusy: true,
        isDisabled: false,
        isStarting: false,
        commands: [],
        harness: makeHarness({ steering: { isSupported: true, isBlockedByInteraction: false } }),
        attachments: makeAttachments(),
        ...props,
      }),
    }),
  );
}

describe("AgentComposer mid-turn steering UX (004-acp-turn-steering)", () => {
  it("should render both Stop and Queue/Steer buttons during an active turn on a steering-capable agent and enable when draft is non-empty", () => {
    const emptyHtml = renderComposer({ draftStore: createComposerDraftStore("") });
    expect(emptyHtml).toContain('aria-label="Stop the agent"');
    expect(emptyHtml).toContain('data-steer-send="true"');
    expect(emptyHtml).toContain("Queue a steering message while Google Antigravity works");
    const emptySteerBtn = emptyHtml.match(/<button[^>]*data-steer-send="true"[^>]*>/)?.[0];
    expect(emptySteerBtn).toBeDefined();
    expect(emptySteerBtn).toContain('aria-disabled="true"');

    const draftHtml = renderComposer({ draftStore: createComposerDraftStore("Skip UI changes") });
    expect(draftHtml).toContain('aria-label="Stop the agent"');
    const activeSteerBtn = draftHtml.match(/<button[^>]*data-steer-send="true"[^>]*>/)?.[0];
    expect(activeSteerBtn).toBeDefined();
    expect(activeSteerBtn).not.toContain('aria-disabled="true"');

    // Image attachments remain enabled while steering a vision-capable turn (including removing/adding pictures on edited items)
    const attachBtn = draftHtml.match(/<button[^>]*aria-label="Attach images"[^>]*>/)?.[0];
    expect(attachBtn).toBeDefined();
    expect(attachBtn).not.toContain("disabled");

    const returnedWithImageHtml = renderComposer({
      draftStore: createComposerDraftStore("Update screenshot"),
      attachments: makeAttachments({
        images: [
          {
            id: "img-1",
            name: "mockup.png",
            mimeType: "image/png",
            byteSize: 2048,
            data: "aGVsbG8=",
            previewUrl: "blob:mockup",
          },
        ],
      }),
    });
    expect(returnedWithImageHtml).toContain("astryx-chat-composer-drawer");
    expect(returnedWithImageHtml).toContain('src="blob:mockup"');
    expect(returnedWithImageHtml).toContain("mockup.png");
    const removeThumbBtn = returnedWithImageHtml.match(/<button[^>]*aria-label="Remove mockup\.png[^"]*"[^>]*>/)?.[0];
    expect(removeThumbBtn).toBeDefined();
    expect(removeThumbBtn).not.toContain("disabled");
    const returnedAttachBtn = returnedWithImageHtml.match(/<button[^>]*aria-label="Attach images"[^>]*>/)?.[0];
    expect(returnedAttachBtn).toBeDefined();
    expect(returnedAttachBtn).not.toContain("disabled");
  });

  it("should render unsubmitted steering queue items in AgentComposer drawer with Edit, Submit, and Cancel icon actions", () => {
    const html = renderComposer({
      draftStore: createComposerDraftStore(""),
      harness: makeHarness({
        steering: {
          isSupported: true,
          isBlockedByInteraction: false,
          items: [
            { id: "p-0", text: "Sending now", at: "2026-12-18T10:00:01Z", status: "submitting" },
            { id: "p-1", text: "Also check tests", imageCount: 2, at: "2026-12-18T10:00:02Z", status: "pending" },
            {
              id: "p-2",
              text: "Retry this steer",
              at: "2026-12-18T10:00:03Z",
              status: "pending",
              error: "Session busy",
            },
          ],
          onEditItem: vi.fn(),
          onSubmitItem: vi.fn(),
          onCancelItem: vi.fn(),
        },
      }),
    });

    expect(html).toContain('data-steering-drawer="true"');
    expect(html).toContain("Sending now");
    expect(html).toContain("Sending…");
    expect(html).toContain("Also check tests");
    expect(html).toContain("Queued");
    expect(html).toContain("Retry this steer");
    expect(html).toContain("Not sent");
    expect(html).toContain("Session busy");

    // Only the 2 pending (unsubmitted) items expose Edit, Submit, and Cancel icon actions; the submitting item does not.
    expect(html.match(/aria-label="Edit steering message"/g)).toHaveLength(2);
    expect(html.match(/aria-label="Submit steering message"/g)).toHaveLength(2);
    expect(html.match(/aria-label="Cancel steering message"/g)).toHaveLength(2);
    const submitButtons = html.match(/<button[^>]*aria-label="Submit steering message"[^>]*>/g) ?? [];
    for (const btn of submitButtons) {
      expect(btn).not.toContain('aria-disabled="true"');
      expect(btn).not.toContain("disabled");
    }
  });

  it("should disable drawer Submit while a permission or question is pending while keeping Edit and Cancel enabled", () => {
    const blockedHtml = renderComposer({
      draftStore: createComposerDraftStore("Keep this draft safe"),
      harness: makeHarness({
        steering: {
          isSupported: true,
          isBlockedByInteraction: true,
          items: [{ id: "p-1", text: "After allowing, run tests only", at: "2026-12-18T10:00:02Z", status: "pending" }],
          onEditItem: vi.fn(),
          onSubmitItem: vi.fn(),
          onCancelItem: vi.fn(),
        },
      }),
    });
    expect(blockedHtml).toContain("Waiting for permission or question");
    expect(blockedHtml).toContain("Waiting for response");
    expect(blockedHtml).toContain('aria-label="Stop the agent"');
    expect(blockedHtml).toContain('data-steering-drawer="true"');
    expect(blockedHtml).toContain("After allowing, run tests only");

    // Composer button stays enabled so the user can queue additional steering messages into the drawer
    const stageBtn = blockedHtml.match(/<button[^>]*data-steer-send="true"[^>]*>/)?.[0];
    expect(stageBtn).toBeDefined();
    expect(stageBtn).not.toContain('aria-disabled="true"');

    // Inside the drawer, Submit is disabled while waiting for approval, while Edit and Cancel stay enabled
    const drawerEdit = blockedHtml.match(/<button[^>]*aria-label="Edit steering message"[^>]*>/)?.[0];
    expect(drawerEdit).toBeDefined();
    expect(drawerEdit).not.toContain("disabled");
    const drawerSubmit = blockedHtml.match(/<button[^>]*aria-label="Submit steering message"[^>]*>/)?.[0];
    expect(drawerSubmit).toBeDefined();
    expect(drawerSubmit).toContain("disabled");
    const drawerCancel = blockedHtml.match(/<button[^>]*aria-label="Cancel steering message"[^>]*>/)?.[0];
    expect(drawerCancel).toBeDefined();
    expect(drawerCancel).not.toContain("disabled");
  });

  it("should show Stop-only controls and disable attachments while busy on non-steering agents", () => {
    const html = renderComposer({
      agentLabel: "Claude Code",
      draftStore: createComposerDraftStore("Draft for next turn"),
      harness: makeHarness({
        agentId: "claude",
        steering: { isSupported: false, isBlockedByInteraction: false },
      }),
    });
    expect(html).toContain('aria-label="Stop the agent"');
    expect(html).not.toContain('data-steer-send="true"');
    expect(html).not.toContain("Steer Claude Code");
    const attachBtn = html.match(/<button[^>]*aria-label="Attach images"[^>]*>/)?.[0];
    expect(attachBtn).toContain("disabled");
  });

  it("should disable mid-turn image steering on non-vision sessions and disable steering when readonly or starting", () => {
    const nonVisionHtml = renderComposer({
      draftStore: createComposerDraftStore("Use text only"),
      attachments: makeAttachments({
        vision: {
          agentSupportsImages: true,
          modelSupport: "unsupported",
          isSupported: false,
          reason: "Text-only model selected",
        },
      }),
    });
    const nonVisionAttach = nonVisionHtml.match(/<button[^>]*aria-label="Attach images"[^>]*>/)?.[0];
    expect(nonVisionAttach).toContain("disabled");
    const textSteerBtn = nonVisionHtml.match(/<button[^>]*data-steer-send="true"[^>]*>/)?.[0];
    expect(textSteerBtn).toBeDefined();
    expect(textSteerBtn).not.toContain('aria-disabled="true"');

    const readonlyHtml = renderComposer({
      draftStore: createComposerDraftStore("Cannot steer"),
      isDisabled: true,
    });
    const readonlySteerBtn = readonlyHtml.match(/<button[^>]*data-steer-send="true"[^>]*>/)?.[0];
    expect(readonlySteerBtn).toBeDefined();
    expect(readonlySteerBtn).toContain('aria-disabled="true"');

    const startingHtml = renderComposer({
      draftStore: createComposerDraftStore("Starting"),
      isStarting: true,
    });
    const startingSteerBtn = startingHtml.match(/<button[^>]*data-steer-send="true"[^>]*>/)?.[0];
    expect(startingSteerBtn).toBeDefined();
    expect(startingSteerBtn).toContain('aria-disabled="true"');
  });

  it("should allow Escape to cancel only when no popup, menu, or dialog is open and event was not prevented", () => {
    const emptyDoc = { querySelector: () => null };
    const openMenuDoc = { querySelector: () => ({}) as Element };

    expect(shouldCancelTurnOnEscape({ key: "Escape", defaultPrevented: false }, emptyDoc)).toBe(true);
    expect(shouldCancelTurnOnEscape({ key: "Enter", defaultPrevented: false }, emptyDoc)).toBe(false);
    expect(shouldCancelTurnOnEscape({ key: "Escape", defaultPrevented: true }, emptyDoc)).toBe(false);
    expect(shouldCancelTurnOnEscape({ key: "Escape", defaultPrevented: false }, openMenuDoc)).toBe(false);
  });

  it("should wire harness steering consistently across all 5 Studio chat surfaces and restore drafts on rejected sends", () => {
    const surfaces = [
      path.join(COMPONENTS_DIR, "agent", "agent-chat-page.tsx"),
      path.join(COMPONENTS_DIR, "ide", "ide-agent-panel.tsx"),
      path.join(COMPONENTS_DIR, "erd", "erd-agent-panel.tsx"),
      path.join(COMPONENTS_DIR, "system-design", "sd-agent-panel.tsx"),
      path.join(COMPONENTS_DIR, "spaces", "spaces-assistant.tsx"),
    ];
    for (const file of surfaces) {
      const source = readFileSync(file, "utf8");
      expect(source, path.basename(file)).toContain("harness={chat.harness}");
    }

    const useAgentChatSource = readFileSync(path.join(COMPONENTS_DIR, "agent", "use-agent-chat.ts"), "utf8");
    expect(useAgentChatSource).toContain("hasPendingTurnInteraction");
    expect(useAgentChatSource).toContain('intent: "prompt" | "steer"');
    expect(useAgentChatSource).toContain("draftStore.setDraft(rawDraft)");
  });

  it("should show the working loading ring and pulsing status in the parent composer while delegated subagents are active", () => {
    const idleWithSubagents = renderComposer({
      agentLabel: "OpenCode",
      isBusy: false,
      activeSubagentsCount: 2,
      draftStore: createComposerDraftStore(""),
      harness: makeHarness({
        agentId: "opencode",
        steering: { isSupported: false, isBlockedByInteraction: false },
      }),
    });
    expect(idleWithSubagents).toContain("OpenCode · 2 subagents working");
    expect(idleWithSubagents).toContain("acu-working-ring");
    expect(idleWithSubagents).toContain('data-working-ring="true"');
    expect(idleWithSubagents).toContain('aria-label="Stop active subagents"');

    const typingWithSubagents = renderComposer({
      agentLabel: "OpenCode",
      isBusy: false,
      activeSubagentsCount: 1,
      draftStore: createComposerDraftStore("Check status"),
      harness: makeHarness({
        agentId: "opencode",
        steering: { isSupported: false, isBlockedByInteraction: false },
      }),
    });
    expect(typingWithSubagents).toContain("OpenCode · 1 subagent working");
    expect(typingWithSubagents).toContain('aria-label="Stop active subagents"');
    expect(typingWithSubagents).toContain('aria-label="Send"');
  });
});
