import type { SdConversationSummary } from "@speckit-studio/client/browser";
import { describe, expect, it, vi } from "vitest";
import { createSdConversationSyncer } from "../use-sd-conversations";

function makeConversation(overrides: Partial<SdConversationSummary> = {}): SdConversationSummary {
  return {
    id: "sdconv_1",
    projectId: "proj_1",
    gatewaySessionId: "gw_1",
    harnessSessionId: null,
    agentId: "claude-code",
    agentLabel: "Claude Code",
    title: "New Chat",
    defaultScope: "active_view",
    status: "active",
    isArchived: false,
    lastActivityAt: "2026-12-18T00:00:00.000Z",
    createdAt: "2026-12-18T00:00:00.000Z",
    updatedAt: "2026-12-18T00:00:00.000Z",
    ...overrides,
  };
}

describe("createSdConversationSyncer", () => {
  it("should deduplicate concurrent back-to-back session syncs into a single create call", async () => {
    let resolveCreate!: (value: SdConversationSummary) => void;
    const createConversation = vi.fn(
      () =>
        new Promise<SdConversationSummary>((resolve) => {
          resolveCreate = resolve;
        }),
    );
    const updateConversation = vi.fn(async () => makeConversation());

    const syncer = createSdConversationSyncer({ createConversation, updateConversation });
    const summary = {
      id: "gw_1",
      agentSessionId: null,
      title: null,
      agentId: "claude-code",
      agentLabel: "Claude Code",
      status: "ready" as const,
      isBusy: false,
    };

    const p1 = syncer.sync({ summary, scope: "active_view", activeConversationId: null, knownConversations: [] });
    const p2 = syncer.sync({ summary, scope: "active_view", activeConversationId: null, knownConversations: [] });

    expect(createConversation).toHaveBeenCalledTimes(1);
    expect(updateConversation).not.toHaveBeenCalled();

    resolveCreate(makeConversation());
    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1?.id).toBe("sdconv_1");
    expect(r2?.id).toBe("sdconv_1");
    expect(createConversation).toHaveBeenCalledTimes(1);
    expect(updateConversation).not.toHaveBeenCalled();
  });

  it("should serialize a changed sync arriving during create into a follow-up update instead of a second create", async () => {
    let resolveCreate!: (value: SdConversationSummary) => void;
    const createConversation = vi.fn(
      () =>
        new Promise<SdConversationSummary>((resolve) => {
          resolveCreate = resolve;
        }),
    );
    const updateConversation = vi.fn(async (id, patch) =>
      makeConversation({ id, title: patch.title ?? "New Chat", harnessSessionId: patch.harnessSessionId ?? null }),
    );

    const syncer = createSdConversationSyncer({ createConversation, updateConversation });
    const initialSummary = {
      id: "gw_2",
      agentSessionId: null,
      title: null,
      agentId: "claude-code",
      agentLabel: "Claude Code",
      status: "ready" as const,
      isBusy: false,
    };
    const updatedSummary = {
      ...initialSummary,
      agentSessionId: "hr_2",
      title: "Event-Driven Checkout",
      isBusy: true,
    };

    const p1 = syncer.sync({
      summary: initialSummary,
      scope: "active_view",
      activeConversationId: null,
      knownConversations: [],
    });
    // Arrives while POST /conversations is still in flight
    void syncer.sync({
      summary: updatedSummary,
      scope: "active_view",
      activeConversationId: null,
      knownConversations: [],
    });

    resolveCreate(makeConversation({ id: "sdconv_2", gatewaySessionId: "gw_2" }));
    await p1;
    // Allow queued follow-up microtask to settle
    await new Promise((r) => setTimeout(r, 0));

    expect(createConversation).toHaveBeenCalledTimes(1);
    expect(updateConversation).toHaveBeenCalledTimes(1);
    expect(updateConversation).toHaveBeenCalledWith(
      "sdconv_2",
      expect.objectContaining({
        title: "Event-Driven Checkout",
        gatewaySessionId: "gw_2",
        harnessSessionId: "hr_2",
        status: "active",
      }),
    );
  });

  it("should update an existing known conversation matched by gatewaySessionId even when activeConversationId is null", async () => {
    const createConversation = vi.fn(async () => makeConversation());
    const updateConversation = vi.fn(async () => makeConversation({ id: "sdconv_existing", title: "Updated" }));

    const syncer = createSdConversationSyncer({ createConversation, updateConversation });
    const saved = await syncer.sync({
      summary: {
        id: "gw_existing",
        agentSessionId: "hr_existing",
        title: "Updated",
        agentId: "claude-code",
        agentLabel: "Claude Code",
        status: "ready",
        isBusy: false,
      },
      scope: "project_summary",
      activeConversationId: null,
      knownConversations: [{ id: "sdconv_existing", gatewaySessionId: "gw_existing" }],
    });

    expect(saved?.id).toBe("sdconv_existing");
    expect(createConversation).not.toHaveBeenCalled();
    expect(updateConversation).toHaveBeenCalledTimes(1);
    expect(updateConversation).toHaveBeenCalledWith(
      "sdconv_existing",
      expect.objectContaining({ gatewaySessionId: "gw_existing" }),
    );
  });
});
