import { useMemo, useState } from "react";
import type { AcpGatewayClient } from "../../acp/gateway-client";
import { transcriptCache } from "../../acp/transcript-cache";
import type { SessionSummary } from "../../acp/types";
import { formatError } from "../../api";
import {
  announceActiveSession,
  announceSessionTitle,
  forgetSession,
  readActiveSessionId,
} from "../agent/active-session-pointer";
import {
  agentKeptHistoryMessage,
  REGENERATE_TITLE_FAILED_MESSAGE,
  type SessionActionHandlers,
} from "../agent/session-list";
import { useToast } from "@astryxdesign/core/Toast";

/**
 * Session actions for the sidebar's ⋮ menus. Each calls the gateway, then refreshes the
 * sidebar list. An open Agent page catches up on its next poll; a deleted open chat
 * switches away when its event stream reports 404.
 */
export function useSidebarSessionActions(
  gateway: AcpGatewayClient | null,
  sessions: readonly SessionSummary[],
  refresh: () => void,
): SessionActionHandlers {
  const showToast = useToast();
  const [regeneratingSessionIds, setRegeneratingSessionIds] = useState<ReadonlySet<string>>(() => new Set());
  return useMemo(() => {
    const run = async (action: (client: AcpGatewayClient) => Promise<unknown>) => {
      if (!gateway) return;
      try {
        await action(gateway);
      } catch (error) {
        // Same feedback as the project row's remove action.
        window.alert(formatError(error));
      } finally {
        refresh();
      }
    };
    const regenerateTitle = async (id: string) => {
      if (!gateway) return;
      setRegeneratingSessionIds((prev) => {
        const next = new Set(prev);
        next.add(id);
        return next;
      });
      try {
        const { session } = await gateway.regenerateSessionTitle(id);
        if (session.title) {
          announceSessionTitle({
            projectId: session.projectId,
            sessionId: session.id,
            title: session.title,
            titleSource: session.titleSource ?? "generated",
          });
        }
        refresh();
      } catch {
        showToast({ body: REGENERATE_TITLE_FAILED_MESSAGE });
      } finally {
        setRegeneratingSessionIds((prev) => {
          if (!prev.has(id)) return prev;
          const next = new Set(prev);
          next.delete(id);
          return next;
        });
      }
    };
    return {
      regeneratingSessionIds,
      onEnd: (id) => void run((client) => client.endSession(id)),
      onRename: (id, title) =>
        void run(async (client) => {
          const { session } = await client.renameSession(id, title);
          if (session.title) {
            announceSessionTitle({
              projectId: session.projectId,
              sessionId: session.id,
              title: session.title,
              titleSource: session.titleSource ?? "custom",
            });
          }
        }),
      onRegenerateTitle: (id) => void regenerateTitle(id),
      onSetArchived: (id, isArchived) => void run((client) => client.setSessionArchived(id, isArchived)),
      onDelete: (id) =>
        void run(async (client) => {
          const { agentHistoryDeleted } = await client.deleteSession(id);
          const session = sessions.find((s) => s.id === id);
          const removedIds = new Set<string>([id]);
          let grew = true;
          while (grew) {
            grew = false;
            for (const s of sessions) {
              if (s.parentSessionId && removedIds.has(s.parentSessionId) && !removedIds.has(s.id)) {
                removedIds.add(s.id);
                grew = true;
              }
            }
          }
          const activeInProject = session ? readActiveSessionId(localStorage, session.projectId) : null;
          const wasActive = Boolean(activeInProject && removedIds.has(activeInProject));
          for (const removedId of removedIds) {
            const target = sessions.find((s) => s.id === removedId);
            if (target) forgetSession(localStorage, target.projectId, removedId);
            transcriptCache.delete(removedId);
          }
          if (session && wasActive) announceActiveSession({ projectId: session.projectId, sessionId: null });
          if (agentHistoryDeleted === false && session && session.turnCount > 0) {
            showToast({ body: agentKeptHistoryMessage(session.agentLabel) });
          }
        }),
    };
  }, [gateway, sessions, refresh, showToast, regeneratingSessionIds]);
}
