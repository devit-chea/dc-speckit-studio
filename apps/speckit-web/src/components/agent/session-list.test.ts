import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionSummary } from "../../acp/types";
import { loadAutoTitleEnabled, saveAutoTitleEnabled } from "../../api";
import {
  buildSessionActionItems,
  cannotReopenNote,
  groupSessionsWithChildren,
  REGENERATE_TITLE_FAILED_MESSAGE,
  sessionBannerKindFor,
  validateTitle,
} from "./session-list";

describe("validateTitle", () => {
  it("should accept a name of 1 to 120 characters after trimming", () => {
    expect(validateTitle("  Spec review  ")).toBeNull();
    expect(validateTitle("x".repeat(120))).toBeNull();
  });

  it("should reject empty, overlong, and multi-line names", () => {
    expect(validateTitle("   ")).toMatch(/enter a name/i);
    expect(validateTitle("x".repeat(121))).toMatch(/120/);
    expect(validateTitle("two\nlines")).toMatch(/line breaks/i);
  });
});

describe("cannotReopenNote", () => {
  const session = (overrides: Partial<SessionSummary>) => ({ isLive: false, reopen: "replay", ...overrides }) as SessionSummary;

  it("should label a stopped session whose agent can't reopen it", () => {
    expect(cannotReopenNote(session({ reopen: "none" }))).toMatch(/Can.t be reopened/);
  });

  it("should not label running sessions or ones that can be reopened", () => {
    expect(cannotReopenNote(session({ reopen: "none", isLive: true }))).toBe("");
    expect(cannotReopenNote(session({ reopen: "resume" }))).toBe("");
  });
});

describe("AutoTitlePreference storage helpers (US4)", () => {
  const prevStorage = globalThis.localStorage;

  beforeEach(() => {
    const map = new Map<string, string>();
    Object.assign(globalThis, {
      localStorage: {
        get length() {
          return map.size;
        },
        clear: () => map.clear(),
        getItem: (key: string) => map.get(key) ?? null,
        key: (index: number) => Array.from(map.keys())[index] ?? null,
        removeItem: (key: string) => map.delete(key),
        setItem: (key: string, value: string) => map.set(key, value),
      },
    });
  });

  afterEach(() => {
    Object.assign(globalThis, { localStorage: prevStorage });
  });

  it("should default to enabled (true) and persist explicit false/true toggles", () => {
    expect(loadAutoTitleEnabled()).toBe(true);
    saveAutoTitleEnabled(false);
    expect(localStorage.getItem("speckit_studio_auto_title")).toBe("false");
    expect(loadAutoTitleEnabled()).toBe(false);
    saveAutoTitleEnabled(true);
    expect(localStorage.getItem("speckit_studio_auto_title")).toBe("true");
    expect(loadAutoTitleEnabled()).toBe(true);
  });
});

describe("SessionActionsMenu Regenerate title action (US4)", () => {
  const makeSession = (overrides: Partial<SessionSummary> = {}): SessionSummary => ({
    id: "s-1",
    agentId: "claude",
    agentLabel: "Claude",
    projectId: "demo",
    cwd: "/tmp/demo",
    title: "Existing title",
    titleSource: "provisional",
    status: "ready",
    endReason: null,
    isLive: true,
    isBusy: false,
    pendingPermissions: 0,
    hasSpeckitTools: true,
    turnCount: 1,
    createdAt: "2026-12-01T10:00:00.000Z",
    lastActivityAt: "2026-12-01T10:00:00.000Z",
    agentInfo: null,
    runId: "run-1",
    reopen: "replay",
    ...overrides,
  });

  it("should place Regenerate title directly after Rename and enable it for live writable sessions with >= 1 turn", () => {
    const onRegenerateTitle = vi.fn();
    const items = buildSessionActionItems({
      session: makeSession({ isLive: true, turnCount: 2 }),
      isReadonly: false,
      isRegenerating: false,
      onRenameStart: vi.fn(),
      onDeleteStart: vi.fn(),
      onEnd: vi.fn(),
      onSetArchived: vi.fn(),
      onRegenerateTitle,
    });
    const labels = items.map((item) => ("label" in item ? item.label : "---"));
    expect(labels[0]).toBe("Rename");
    expect(labels[1]).toBe("Regenerate title");
    const regen = items[1] as { label: string; isDisabled?: boolean; onClick?: () => void };
    expect(regen.isDisabled).toBe(false);
    regen.onClick?.();
    expect(onRegenerateTitle).toHaveBeenCalledWith("s-1");
    expect(REGENERATE_TITLE_FAILED_MESSAGE).toBe("Could not regenerate title. Kept the current title.");
  });

  it("should disable Regenerate title when readonly, ended, 0 turns, or currently regenerating", () => {
    const cases: Array<{ label: string; session?: Partial<SessionSummary>; isReadonly?: boolean; isRegenerating?: boolean }> = [
      { label: "readonly", isReadonly: true },
      { label: "ended", session: { isLive: false } },
      { label: "0 turns", session: { turnCount: 0 } },
      { label: "regenerating", isRegenerating: true },
    ];
    for (const c of cases) {
      const items = buildSessionActionItems({
        session: makeSession(c.session),
        isReadonly: c.isReadonly ?? false,
        isRegenerating: c.isRegenerating ?? false,
        onRenameStart: vi.fn(),
        onDeleteStart: vi.fn(),
        onEnd: vi.fn(),
        onSetArchived: vi.fn(),
        onRegenerateTitle: vi.fn(),
      });
      const regen = items[1] as { label: string; isDisabled?: boolean };
      expect(regen.label).toBe("Regenerate title");
      expect(regen.isDisabled, `expected disabled when ${c.label}`).toBe(true);
    }
  });
});

describe("sessionBannerKindFor", () => {
  it("should return idle-evicted when a writable reopenable session ended due to idle LRU eviction", () => {
    expect(
      sessionBannerKindFor({
        isEnded: true,
        openBlock: null,
        reopenMode: "replay",
        endReason: "idle_evicted",
        isReadonly: false,
      }),
    ).toBe("idle-evicted");
  });

  it("should still prefer openBlock, cannot-reopen, and needs-write over idle-evicted", () => {
    expect(
      sessionBannerKindFor({
        isEnded: true,
        openBlock: "needs-write",
        reopenMode: "replay",
        endReason: "idle_evicted",
        isReadonly: true,
      }),
    ).toBe("needs-write");
    expect(
      sessionBannerKindFor({
        isEnded: true,
        openBlock: null,
        reopenMode: "none",
        endReason: "idle_evicted",
        isReadonly: false,
      }),
    ).toBe("cannot-reopen");
    expect(
      sessionBannerKindFor({
        isEnded: true,
        openBlock: null,
        reopenMode: "replay",
        endReason: "user",
        isReadonly: false,
      }),
    ).toBe("ended");
  });
});

describe("groupSessionsWithChildren", () => {
  const buildSession = (overrides: Partial<SessionSummary> = {}): SessionSummary => ({
    id: "sess-1",
    agentId: "claude",
    agentLabel: "Claude Code",
    projectId: "demo",
    cwd: "/tmp/demo",
    title: "Session",
    status: "ready",
    endReason: null,
    isLive: true,
    isBusy: false,
    pendingPermissions: 0,
    hasSpeckitTools: true,
    turnCount: 1,
    createdAt: "2026-12-19T00:00:00.000Z",
    lastActivityAt: "2026-12-19T00:00:00.000Z",
    agentInfo: null,
    runId: "run-1",
    reopen: "replay",
    ...overrides,
  });

  it("nests delegated child sessions under their parent and preserves orphan delegated sessions top-level", () => {
    const parent = buildSession({ id: "p1", title: "Parent session" });
    const child = buildSession({ id: "c1", title: "Child task", parentSessionId: "p1" });
    const orphan = buildSession({ id: "c2", title: "Orphan child", parentSessionId: "missing-parent" });

    const grouped = groupSessionsWithChildren([parent, child, orphan]);
    expect(grouped).toHaveLength(2);
    expect(grouped[0]?.parent.id).toBe("p1");
    expect(grouped[0]?.children.map((c) => c.id)).toEqual(["c1"]);
    expect(grouped[1]?.parent.id).toBe("c2");
    expect(grouped[1]?.children).toEqual([]);
  });
});
