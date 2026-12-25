import { Theme } from "@astryxdesign/core/theme";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ActivityStep } from "../../acp/conversation-blocks";
import type { ToolCallFields } from "../../acp/types";
import {
  AGENT_ACTIVITY_PREVIEW_STORAGE_KEY,
  loadAgentActivityPreviewMode,
  saveAgentActivityPreviewMode,
  subscribeAgentActivityPreviewMode,
} from "../../api";
import { defaultThemeSlug, themes } from "../../astryx-themes";
import { ActivityGroup } from "./activity-group";
import { ThinkingDisclosure } from "./thinking-disclosure";
import { ToolCallGroup } from "./tool-call-group";
import { reconcileActivityDisclosureOpen, resolveActivityDisclosureOpen } from "./use-activity-disclosure";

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

describe("Agent activity preview mode storage", () => {
  const prevStorage = globalThis.localStorage;
  let storage: Storage;

  beforeEach(() => {
    storage = createMemoryStorage();
    Object.assign(globalThis, { localStorage: storage });
  });

  afterEach(() => {
    Object.assign(globalThis, { localStorage: prevStorage });
  });

  it("should default to collapsed when unset or invalid and persist expanded/collapsed/auto to localStorage", () => {
    expect(loadAgentActivityPreviewMode()).toBe("collapsed");

    storage.setItem(AGENT_ACTIVITY_PREVIEW_STORAGE_KEY, "unexpected-value");
    expect(loadAgentActivityPreviewMode()).toBe("collapsed");

    saveAgentActivityPreviewMode("expanded");
    expect(storage.getItem(AGENT_ACTIVITY_PREVIEW_STORAGE_KEY)).toBe("expanded");
    expect(loadAgentActivityPreviewMode()).toBe("expanded");

    saveAgentActivityPreviewMode("auto");
    expect(storage.getItem(AGENT_ACTIVITY_PREVIEW_STORAGE_KEY)).toBe("auto");
    expect(loadAgentActivityPreviewMode()).toBe("auto");

    saveAgentActivityPreviewMode("collapsed");
    expect(storage.getItem(AGENT_ACTIVITY_PREVIEW_STORAGE_KEY)).toBe("collapsed");
    expect(loadAgentActivityPreviewMode()).toBe("collapsed");
  });

  it("should notify subscribers on saves and degrade gracefully when localStorage throws", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeAgentActivityPreviewMode(listener);

    saveAgentActivityPreviewMode("auto");
    expect(listener).toHaveBeenCalledTimes(1);

    Object.assign(globalThis, {
      localStorage: {
        getItem: () => {
          throw new Error("blocked");
        },
        setItem: () => {
          throw new Error("blocked");
        },
      },
    });
    saveAgentActivityPreviewMode("expanded");
    expect(loadAgentActivityPreviewMode()).toBe("expanded");
    expect(listener).toHaveBeenCalledTimes(2);

    unsubscribe();
    saveAgentActivityPreviewMode("collapsed");
    expect(listener).toHaveBeenCalledTimes(2);
  });
});

describe("Agent activity disclosure state transitions", () => {
  it("should resolve initial open state across always expanded, always collapsed, and auto modes", () => {
    expect(resolveActivityDisclosureOpen("expanded", false)).toBe(true);
    expect(resolveActivityDisclosureOpen("expanded", true)).toBe(true);

    expect(resolveActivityDisclosureOpen("collapsed", false)).toBe(false);
    expect(resolveActivityDisclosureOpen("collapsed", true)).toBe(false);

    expect(resolveActivityDisclosureOpen("auto", true)).toBe(true);
    expect(resolveActivityDisclosureOpen("auto", false)).toBe(false);

    expect(resolveActivityDisclosureOpen("expanded", false, false)).toBe(false);
    expect(resolveActivityDisclosureOpen("collapsed", false, true)).toBe(true);
  });

  it("should expand during a live turn and collapse when the turn ends in auto mode while preserving mid-turn toggles", () => {
    // Turn ends -> auto collapses
    expect(
      reconcileActivityDisclosureOpen({
        prevMode: "auto",
        nextMode: "auto",
        prevIsLive: true,
        nextIsLive: false,
      }),
    ).toBe(false);

    // Turn starts -> auto expands
    expect(
      reconcileActivityDisclosureOpen({
        prevMode: "auto",
        nextMode: "auto",
        prevIsLive: false,
        nextIsLive: true,
      }),
    ).toBe(true);

    // Streaming continues within the same live turn -> preserve manual toggle
    expect(
      reconcileActivityDisclosureOpen({
        prevMode: "auto",
        nextMode: "auto",
        prevIsLive: true,
        nextIsLive: true,
      }),
    ).toBeNull();

    // Non-auto modes ignore turn completion
    expect(
      reconcileActivityDisclosureOpen({
        prevMode: "expanded",
        nextMode: "expanded",
        prevIsLive: true,
        nextIsLive: false,
      }),
    ).toBeNull();
    expect(
      reconcileActivityDisclosureOpen({
        prevMode: "collapsed",
        nextMode: "collapsed",
        prevIsLive: true,
        nextIsLive: false,
      }),
    ).toBeNull();

    // Changing preference mode immediately reconciles existing disclosures
    expect(
      reconcileActivityDisclosureOpen({
        prevMode: "collapsed",
        nextMode: "expanded",
        prevIsLive: false,
        nextIsLive: false,
      }),
    ).toBe(true);
    expect(
      reconcileActivityDisclosureOpen({
        prevMode: "expanded",
        nextMode: "collapsed",
        prevIsLive: true,
        nextIsLive: true,
      }),
    ).toBe(false);
    expect(
      reconcileActivityDisclosureOpen({
        prevMode: "expanded",
        nextMode: "auto",
        prevIsLive: false,
        nextIsLive: false,
      }),
    ).toBe(false);
    expect(
      reconcileActivityDisclosureOpen({
        prevMode: "collapsed",
        nextMode: "auto",
        prevIsLive: true,
        nextIsLive: true,
      }),
    ).toBe(true);
  });
});

describe("Agent activity components honor persisted preview mode", () => {
  const prevStorage = globalThis.localStorage;
  let storage: Storage;

  const steps: ActivityStep[] = [
    { kind: "thought", id: "t1", text: "Check existing preferences" },
    { kind: "tools", id: "x1", toolCallIds: ["c1", "c2"] },
  ];
  const toolCalls: Record<string, ToolCallFields> = {
    c1: { toolCallId: "c1", name: "read", status: "completed", locations: [{ path: "/repo/a.ts" }] },
    c2: { toolCallId: "c2", name: "edit", status: "in_progress", locations: [{ path: "/repo/b.ts" }] },
  };

  beforeEach(() => {
    storage = createMemoryStorage();
    Object.assign(globalThis, { localStorage: storage });
  });

  afterEach(() => {
    Object.assign(globalThis, { localStorage: prevStorage });
  });

  it("should render ActivityGroup, ToolCallGroup, and ThinkingDisclosure expanded in expanded mode even after a turn ends", () => {
    saveAgentActivityPreviewMode("expanded");

    const activityHtml = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]}>
        <ActivityGroup id="a1" steps={steps} toolCalls={toolCalls} isLive={false} isTrailing={false} />
      </Theme>,
    );
    expect(activityHtml).toContain('aria-expanded="true"');
    expect(activityHtml).toContain("sk-activity-branch-list");
    expect(activityHtml).toContain("Check existing preferences");

    const toolsHtml = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]}>
        <ToolCallGroup toolCallIds={["c1", "c2"]} toolCalls={toolCalls} isLive={false} />
      </Theme>,
    );
    expect(toolsHtml).toContain('aria-expanded="true"');

    const thoughtHtml = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]}>
        <ThinkingDisclosure id="t1" text="Full thought body" isLive={false} isTrailing={false} />
      </Theme>,
    );
    expect(thoughtHtml).toContain('aria-expanded="true"');
    expect(thoughtHtml).toContain("Full thought body");
  });

  it("should expand during a live turn and render collapsed on completed turns in auto mode", () => {
    saveAgentActivityPreviewMode("auto");

    const liveActivity = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]}>
        <ActivityGroup id="a-live" steps={steps} toolCalls={toolCalls} isLive={true} isTrailing={true} />
      </Theme>,
    );
    expect(liveActivity).toContain('aria-expanded="true"');
    expect(liveActivity).toContain("sk-activity-branch-list");

    const doneActivity = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]}>
        <ActivityGroup id="a-done" steps={steps} toolCalls={toolCalls} isLive={false} isTrailing={false} />
      </Theme>,
    );
    expect(doneActivity).toContain('aria-expanded="false"');
    expect(doneActivity).not.toContain("sk-activity-branch-list");

    const liveTools = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]}>
        <ToolCallGroup toolCallIds={["c1", "c2"]} toolCalls={toolCalls} isLive={true} />
      </Theme>,
    );
    expect(liveTools).toContain('aria-expanded="true"');

    const doneTools = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]}>
        <ToolCallGroup toolCallIds={["c1", "c2"]} toolCalls={toolCalls} isLive={false} />
      </Theme>,
    );
    expect(doneTools).toContain('aria-expanded="false"');
  });

  it("should render collapsed during live and completed turns in collapsed mode", () => {
    saveAgentActivityPreviewMode("collapsed");

    const liveActivity = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]}>
        <ActivityGroup id="a-live" steps={steps} toolCalls={toolCalls} isLive={true} isTrailing={true} />
      </Theme>,
    );
    expect(liveActivity).toContain('aria-expanded="false"');
    expect(liveActivity).not.toContain("sk-activity-branch-list");
  });
});
