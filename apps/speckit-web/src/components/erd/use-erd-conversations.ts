import type {
  BrowserErdClient,
  ErdConversationScope,
  ErdConversationSummary,
  UpdateErdConversationInput,
} from "@speckit-studio/client/browser";
import { useCallback, useEffect, useRef, useState } from "react";
import type { AcpGatewayClient } from "../../acp/gateway-client";
import type { SessionSummary } from "../../acp/types";
import { formatError } from "../../api";

export interface UseErdConversationsOptions {
  client: BrowserErdClient;
  gateway: AcpGatewayClient | null;
  projectId: string;
  /** Conversation ID or "new" requested by route/sidebar; undefined picks most recent conversation. */
  requestedConversationId?: string;
  onConversationsChanged?: () => void;
  onSelectConversationRoute?: (conversationId: string | undefined) => void;
}

export function useErdConversations(opts: UseErdConversationsOptions) {
  const { client, gateway, projectId, requestedConversationId, onConversationsChanged, onSelectConversationRoute } = opts;
  const [conversations, setConversations] = useState<ErdConversationSummary[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(
    requestedConversationId && requestedConversationId !== "new" ? requestedConversationId : null,
  );
  const [isLoading, setIsLoading] = useState(true);
  const [isRestoringHarness, setIsRestoringHarness] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const syncingRef = useRef<Set<string>>(new Set());

  const refresh = useCallback(async () => {
    try {
      const res = await client.listErdConversations(projectId);
      setConversations(res.conversations);
      setError(null);
      return res.conversations;
    } catch (e) {
      setError(formatError(e));
      return [];
    } finally {
      setIsLoading(false);
    }
  }, [client, projectId]);

  useEffect(() => {
    setIsLoading(true);
    void refresh().then((list) => {
      if (requestedConversationId === "new") {
        setActiveConversationId(null);
      } else if (requestedConversationId) {
        const match = list.find(
          (c) => c.id === requestedConversationId || c.gatewaySessionId === requestedConversationId,
        );
        setActiveConversationId(match?.id ?? null);
      } else {
        setActiveConversationId((cur) => {
          if (cur && list.some((c) => c.id === cur)) return cur;
          return list[0]?.id ?? null;
        });
      }
    });
  }, [projectId, refresh]);

  // Sync external route/sidebar switches
  useEffect(() => {
    if (requestedConversationId === "new") {
      setActiveConversationId(null);
    } else if (requestedConversationId) {
      const match = conversations.find(
        (c) => c.id === requestedConversationId || c.gatewaySessionId === requestedConversationId,
      );
      if (match) setActiveConversationId(match.id);
    }
  }, [requestedConversationId, conversations]);

  const activeConversation = conversations.find((c) => c.id === activeConversationId) ?? null;

  const selectConversation = useCallback(
    (conversationId: string | null) => {
      setActiveConversationId(conversationId);
      onSelectConversationRoute?.(conversationId ?? "new");
    },
    [onSelectConversationRoute],
  );

  const startNewConversation = useCallback(() => {
    setActiveConversationId(null);
    onSelectConversationRoute?.("new");
  }, [onSelectConversationRoute]);

  /**
   * Persists/updates the active conversation record with the ACP gateway session ID
   * AND the underlying harness agentSessionId so reopening the project restores the exact harness session.
   */
  const syncGatewaySession = useCallback(
    async (summary: SessionSummary, scope: ErdConversationScope): Promise<ErdConversationSummary | null> => {
      const dedupeKey = `${summary.id}:${summary.agentSessionId ?? ""}:${summary.title ?? ""}:${summary.status}:${summary.turnCount}`;
      if (syncingRef.current.has(dedupeKey)) return null;
      syncingRef.current.add(dedupeKey);

      try {
        const existing =
          conversations.find((c) => c.gatewaySessionId === summary.id) ??
          (activeConversationId ? conversations.find((c) => c.id === activeConversationId && !c.gatewaySessionId) : undefined);

        const nextTitle = summary.title?.trim() || existing?.title || "New Chat";
        const mappedStatus =
          summary.status === "starting" || summary.status === "ready" || summary.status === "closed" || summary.status === "failed"
            ? summary.status
            : "ready";

        let saved: ErdConversationSummary;
        if (existing) {
          const patch: UpdateErdConversationInput = {
            gatewaySessionId: summary.id,
            ...(summary.agentSessionId ? { harnessSessionId: summary.agentSessionId } : {}),
            agentId: summary.agentId,
            agentLabel: summary.agentLabel,
            title: nextTitle,
            defaultScope: scope,
            status: mappedStatus,
            lastActivityAt: summary.lastActivityAt,
          };
          const res = await client.updateErdConversation(projectId, existing.id, patch);
          saved = res.conversation;
        } else {
          const res = await client.createErdConversation(projectId, {
            title: nextTitle,
            defaultScope: scope,
            gatewaySessionId: summary.id,
            harnessSessionId: summary.agentSessionId ?? null,
            agentId: summary.agentId,
            agentLabel: summary.agentLabel,
            status: mappedStatus,
          });
          saved = res.conversation;
        }

        setConversations((prev) => {
          const others = prev.filter((c) => c.id !== saved.id);
          return [saved, ...others];
        });
        setActiveConversationId(saved.id);
        onSelectConversationRoute?.(saved.id);
        onConversationsChanged?.();
        return saved;
      } catch (e) {
        setError(formatError(e));
        return null;
      } finally {
        syncingRef.current.delete(dedupeKey);
      }
    },
    [client, projectId, conversations, activeConversationId, onConversationsChanged, onSelectConversationRoute],
  );

  /**
   * Disaster-recovery restore: if `speckit-acp` no longer holds `gatewaySessionId`
   * (e.g., gateway SQLite was reset) but `erd_conversations` saved `harnessSessionId` + `agentId`,
   * recreate a gateway session directly bound to `restoreAgentSessionId` and update SQLite.
   */
  const restoreMissingHarnessSession = useCallback(
    async (conv: ErdConversationSummary): Promise<string | null> => {
      if (!gateway || !conv.harnessSessionId || !conv.agentId) return null;
      setIsRestoringHarness(true);
      try {
        const res = await gateway.createSession({
          agentId: conv.agentId,
          projectId: `erd:${projectId}`,
          withSpeckitTools: true,
          restoreAgentSessionId: conv.harnessSessionId,
        });
        const updated = await client.updateErdConversation(projectId, conv.id, {
          gatewaySessionId: res.session.id,
          harnessSessionId: res.session.agentSessionId ?? conv.harnessSessionId,
          status: "ready",
        });
        setConversations((prev) => prev.map((c) => (c.id === updated.conversation.id ? updated.conversation : c)));
        onConversationsChanged?.();
        return res.session.id;
      } catch (e) {
        setError(`Could not restore harness session: ${formatError(e)}`);
        return null;
      } finally {
        setIsRestoringHarness(false);
      }
    },
    [gateway, projectId, client, onConversationsChanged],
  );

  const renameConversation = useCallback(
    async (conversationId: string, title: string) => {
      const trimmed = title.trim();
      if (!trimmed) return;
      const res = await client.updateErdConversation(projectId, conversationId, { title: trimmed });
      setConversations((prev) => prev.map((c) => (c.id === conversationId ? res.conversation : c)));
      onConversationsChanged?.();
    },
    [client, projectId, onConversationsChanged],
  );

  const archiveConversation = useCallback(
    async (conversationId: string) => {
      await client.updateErdConversation(projectId, conversationId, { isArchived: true });
      setConversations((prev) => prev.filter((c) => c.id !== conversationId));
      if (activeConversationId === conversationId) {
        setActiveConversationId(null);
      }
      onConversationsChanged?.();
    },
    [client, projectId, activeConversationId, onConversationsChanged],
  );

  const deleteConversation = useCallback(
    async (conversationId: string) => {
      const target = conversations.find((c) => c.id === conversationId);
      await client.deleteErdConversation(projectId, conversationId, true);
      if (target?.gatewaySessionId && gateway) {
        void gateway.deleteSession(target.gatewaySessionId).catch(() => {});
      }
      setConversations((prev) => prev.filter((c) => c.id !== conversationId));
      if (activeConversationId === conversationId) {
        setActiveConversationId(null);
        onSelectConversationRoute?.("new");
      }
      onConversationsChanged?.();
    },
    [client, projectId, conversations, gateway, activeConversationId, onConversationsChanged, onSelectConversationRoute],
  );

  return {
    conversations,
    activeConversation,
    activeConversationId,
    isLoading,
    isRestoringHarness,
    error,
    dismissError: () => setError(null),
    refresh,
    selectConversation,
    startNewConversation,
    syncGatewaySession,
    restoreMissingHarnessSession,
    renameConversation,
    archiveConversation,
    deleteConversation,
  };
}
