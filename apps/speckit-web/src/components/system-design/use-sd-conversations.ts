import type {
  BrowserSystemDesignClient,
  CreateSdConversationInput,
  SdConversationScope,
  SdConversationSummary,
  UpdateSdConversationInput,
} from "@speckit-studio/client/browser";
import { useCallback, useEffect, useRef, useState } from "react";
import type { SessionSummary } from "../../acp/types";
import { formatError } from "../../api";

export interface SdSessionSyncPayload {
  summary: Pick<SessionSummary, "id" | "agentSessionId" | "title" | "agentId" | "agentLabel" | "status" | "isBusy">;
  scope: SdConversationScope;
  activeConversationId: string | null;
  knownConversations: ReadonlyArray<Pick<SdConversationSummary, "id" | "gatewaySessionId">>;
}

export interface SdConversationSyncerDeps {
  createConversation: (input: CreateSdConversationInput) => Promise<SdConversationSummary | null>;
  updateConversation: (
    conversationId: string,
    patch: UpdateSdConversationInput,
  ) => Promise<SdConversationSummary | null>;
  onSynced?: (conversation: SdConversationSummary) => void;
  onError?: (error: unknown) => void;
}

function buildSyncFingerprint(payload: SdSessionSyncPayload): string {
  const { summary, scope } = payload;
  return [
    summary.id,
    summary.agentSessionId ?? "",
    summary.title ?? "",
    summary.agentId ?? "",
    summary.agentLabel ?? "",
    summary.status,
    summary.isBusy ? "1" : "0",
    scope,
  ].join("|");
}

function resolveTargetConversationId(
  payload: SdSessionSyncPayload,
  convIdByGatewaySession: ReadonlyMap<string, string>,
): string | null {
  const sessionId = payload.summary.id;
  const cached = convIdByGatewaySession.get(sessionId);
  if (cached) return cached;

  const byGateway = payload.knownConversations.find((c) => c.gatewaySessionId === sessionId);
  if (byGateway) return byGateway.id;

  if (payload.activeConversationId) {
    const activeRow = payload.knownConversations.find((c) => c.id === payload.activeConversationId);
    if (!activeRow || !activeRow.gatewaySessionId || activeRow.gatewaySessionId === sessionId) {
      return payload.activeConversationId;
    }
  }
  return null;
}

/**
 * Serializes and deduplicates gateway-session -> SD conversation persistence per gateway session ID.
 * Prevents concurrent `POST /conversations` calls when `onSessionSynced` fires back-to-back on session spin-up.
 */
export function createSdConversationSyncer(deps: SdConversationSyncerDeps) {
  const convIdByGatewaySession = new Map<string, string>();
  const inFlightBySession = new Map<string, Promise<SdConversationSummary | null>>();
  const lastFingerprintBySession = new Map<string, string>();
  const pendingBySession = new Map<string, SdSessionSyncPayload>();

  const runSync = async (payload: SdSessionSyncPayload, fingerprint: string): Promise<SdConversationSummary | null> => {
    const { summary, scope } = payload;
    const sessionId = summary.id;
    lastFingerprintBySession.set(sessionId, fingerprint);

    try {
      const targetId = resolveTargetConversationId(payload, convIdByGatewaySession);
      const saved = targetId
        ? await deps.updateConversation(targetId, {
            title: summary.title || undefined,
            defaultScope: scope,
            agentId: summary.agentId,
            agentLabel: summary.agentLabel,
            gatewaySessionId: sessionId,
            harnessSessionId: summary.agentSessionId ?? undefined,
            status: summary.isBusy ? "active" : summary.status === "failed" ? "error" : "idle",
          })
        : await deps.createConversation({
            title: summary.title || "New Chat",
            defaultScope: scope,
            agentId: summary.agentId,
            agentLabel: summary.agentLabel,
            gatewaySessionId: sessionId,
            harnessSessionId: summary.agentSessionId ?? null,
          });

      if (saved) {
        convIdByGatewaySession.set(sessionId, saved.id);
        deps.onSynced?.(saved);
      }
      return saved;
    } catch (err) {
      lastFingerprintBySession.delete(sessionId);
      deps.onError?.(err);
      return null;
    } finally {
      inFlightBySession.delete(sessionId);
      const next = pendingBySession.get(sessionId);
      if (next) {
        pendingBySession.delete(sessionId);
        void sync(next);
      }
    }
  };

  const sync = (payload: SdSessionSyncPayload): Promise<SdConversationSummary | null> => {
    const sessionId = payload.summary.id;
    const fingerprint = buildSyncFingerprint(payload);
    const inFlight = inFlightBySession.get(sessionId);

    if (inFlight) {
      if (lastFingerprintBySession.get(sessionId) !== fingerprint) {
        pendingBySession.set(sessionId, payload);
      }
      return inFlight;
    }

    if (lastFingerprintBySession.get(sessionId) === fingerprint && convIdByGatewaySession.has(sessionId)) {
      return Promise.resolve(null);
    }

    const promise = runSync(payload, fingerprint);
    inFlightBySession.set(sessionId, promise);
    return promise;
  };

  const forgetConversation = (conversationId: string) => {
    for (const [sessionId, convId] of convIdByGatewaySession.entries()) {
      if (convId === conversationId) {
        convIdByGatewaySession.delete(sessionId);
        lastFingerprintBySession.delete(sessionId);
        pendingBySession.delete(sessionId);
      }
    }
  };

  const reset = () => {
    convIdByGatewaySession.clear();
    inFlightBySession.clear();
    lastFingerprintBySession.clear();
    pendingBySession.clear();
  };

  return { sync, forgetConversation, reset };
}

export function useSdConversations(
  client: BrowserSystemDesignClient | null,
  projectId: string | null,
  onChanged?: () => void,
) {
  const [conversations, setConversations] = useState<SdConversationSummary[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const conversationsRef = useRef<SdConversationSummary[]>([]);
  conversationsRef.current = conversations;

  const refresh = useCallback(async () => {
    if (!client || !projectId) {
      setConversations([]);
      return;
    }
    setIsLoading(true);
    setError(null);
    try {
      const res = await client.listSystemDesignConversations(projectId);
      setConversations(res.conversations);
    } catch (err) {
      setError(formatError(err));
    } finally {
      setIsLoading(false);
    }
  }, [client, projectId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const createConversation = useCallback(
    async (input: CreateSdConversationInput = {}) => {
      if (!client || !projectId) return null;
      const res = await client.createSystemDesignConversation(projectId, input);
      setConversations((prev) => [res.conversation, ...prev.filter((c) => c.id !== res.conversation.id)]);
      onChanged?.();
      return res.conversation;
    },
    [client, projectId, onChanged],
  );

  const updateConversation = useCallback(
    async (conversationId: string, patch: UpdateSdConversationInput) => {
      if (!client || !projectId) return null;
      const res = await client.updateSystemDesignConversation(projectId, conversationId, patch);
      setConversations((prev) => prev.map((c) => (c.id === conversationId ? res.conversation : c)));
      onChanged?.();
      return res.conversation;
    },
    [client, projectId, onChanged],
  );

  const createRef = useRef(createConversation);
  createRef.current = createConversation;
  const updateRef = useRef(updateConversation);
  updateRef.current = updateConversation;

  const syncerRef = useRef<ReturnType<typeof createSdConversationSyncer> | null>(null);
  if (!syncerRef.current) {
    syncerRef.current = createSdConversationSyncer({
      createConversation: (input) => createRef.current(input),
      updateConversation: (id, patch) => updateRef.current(id, patch),
      onError: (err) => setError(formatError(err)),
    });
  }

  useEffect(() => {
    syncerRef.current?.reset();
  }, [projectId]);

  const syncGatewaySession = useCallback(
    (
      summary: SdSessionSyncPayload["summary"],
      scope: SdConversationScope,
      activeConversationId: string | null,
    ) =>
      syncerRef.current!.sync({
        summary,
        scope,
        activeConversationId,
        knownConversations: conversationsRef.current,
      }),
    [],
  );

  const deleteConversation = useCallback(
    async (conversationId: string, confirm = true) => {
      if (!client || !projectId) return;
      await client.deleteSystemDesignConversation(projectId, conversationId, confirm);
      syncerRef.current?.forgetConversation(conversationId);
      setConversations((prev) => prev.filter((c) => c.id !== conversationId));
      onChanged?.();
    },
    [client, projectId, onChanged],
  );

  return {
    conversations,
    isLoading,
    error,
    refresh,
    createConversation,
    updateConversation,
    syncGatewaySession,
    deleteConversation,
  };
}
