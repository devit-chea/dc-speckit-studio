import type { DelegatedTaskCancelResult, DelegatedTaskResult } from "@speckit-studio/contracts/acp";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AcpGatewayClient } from "./gateway-client";
import type { Transcript, TranscriptItem } from "./transcript";

const ACTIVE_POLL_INTERVAL_MS = 2_500;
const DELEGATION_TOOL_NAMES = new Set([
  "delegate_task",
  "task_status",
  "task_cancel",
  "orchestrator_capabilities",
]);

export function isActiveDelegatedTask(task: Pick<DelegatedTaskResult, "status">): boolean {
  return task.status === "queued" || task.status === "starting" || task.status === "running";
}

const DELEGATION_TOOL_PATTERN =
  /(?:^|[^a-z0-9_])(delegate_task|task_status|task_cancel|orchestrator_capabilities)(?:$|[^a-z0-9_])/i;

/** Extract bare delegation tool name (handles MCP-prefixed forms and descriptive titles like `Call speckit/delegate_task`). */
export function matchDelegationToolName(rawName: string | null | undefined): string | null {
  if (!rawName) return null;
  const trimmed = rawName.trim().toLowerCase();
  if (!trimmed) return null;
  if (DELEGATION_TOOL_NAMES.has(trimmed)) return trimmed;
  const parts = trimmed.split(/(?:__|\/|:|\.)/);
  const last = parts[parts.length - 1] ?? "";
  if (DELEGATION_TOOL_NAMES.has(last)) return last;
  const match = DELEGATION_TOOL_PATTERN.exec(trimmed);
  return match?.[1] ? match[1].toLowerCase() : null;
}

/**
 * Produces a compact fingerprint of delegation-relevant parent transcript events
 * (delegate_task/task_cancel tool calls and delegation completion/failure notices)
 * so the hook refreshes immediately without subscribing to unrelated stream chunks.
 */
export function computeDelegationSyncSignal(
  transcript: Pick<Transcript, "items" | "toolCalls"> | null | undefined,
): string {
  if (!transcript) return "";
  let toolKey = "";
  for (const [id, call] of Object.entries(transcript.toolCalls)) {
    const matched =
      matchDelegationToolName(call.title) ??
      matchDelegationToolName(call.name) ??
      matchDelegationToolName(call.kind);
    if (matched === "delegate_task" || matched === "task_cancel") {
      toolKey += `${id}:${call.status ?? ""};`;
    }
  }
  let noticeCount = 0;
  for (const item of transcript.items) {
    if (item.kind === "notice" && /delegat/i.test(item.text)) {
      noticeCount += 1;
    }
  }
  return toolKey || noticeCount > 0 ? `${toolKey}#${noticeCount}` : "";
}

export interface UseDelegatedTasksOptions {
  gateway: Pick<AcpGatewayClient, "listDelegations" | "cancelDelegation"> | null;
  parentSessionId: string | null;
  /** Parent session transcript used to trigger immediate refreshes on delegation tool calls / notices. */
  transcript?: Pick<Transcript, "items" | "toolCalls"> | null;
  /** Optional external signal (e.g. child session count/status) that triggers a silent refresh. */
  externalSyncKey?: string;
  /** Poll interval in ms while tasks are active (defaults to 2500ms; set 0 to disable polling in tests). */
  pollIntervalMs?: number;
}

export interface UseDelegatedTasksResult {
  tasks: DelegatedTaskResult[];
  isLoading: boolean;
  error: string | null;
  hasActiveDelegations: boolean;
  activeCount: number;
  cancellingTaskIds: ReadonlySet<string>;
  refresh: () => Promise<void>;
  cancelTask: (taskId: string) => Promise<DelegatedTaskCancelResult | null>;
}

const EMPTY_TASKS: DelegatedTaskResult[] = [];

export function useDelegatedTasks({
  gateway,
  parentSessionId,
  transcript,
  externalSyncKey = "",
  pollIntervalMs = ACTIVE_POLL_INTERVAL_MS,
}: UseDelegatedTasksOptions): UseDelegatedTasksResult {
  const [tasks, setTasks] = useState<DelegatedTaskResult[]>(EMPTY_TASKS);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cancellingTaskIds, setCancellingTaskIds] = useState<ReadonlySet<string>>(() => new Set());
  const requestSeqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  const syncSignal = useMemo(() => computeDelegationSyncSignal(transcript), [transcript]);

  const fetchTasks = useCallback(
    async (opts: { silent?: boolean } = {}) => {
      if (!gateway || !parentSessionId) {
        setTasks(EMPTY_TASKS);
        setError(null);
        setIsLoading(false);
        return;
      }
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      const reqId = ++requestSeqRef.current;
      if (!opts.silent) setIsLoading(true);
      try {
        const res = await gateway.listDelegations({ parentSessionId }, controller.signal);
        if (requestSeqRef.current !== reqId) return;
        setTasks(res.tasks);
        setError(null);
      } catch (err) {
        if (controller.signal.aborted || requestSeqRef.current !== reqId) return;
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        if (requestSeqRef.current === reqId) setIsLoading(false);
      }
    },
    [gateway, parentSessionId],
  );

  // Fetch when session opens/changes.
  useEffect(() => {
    if (!gateway || !parentSessionId) {
      setTasks(EMPTY_TASKS);
      setError(null);
      setIsLoading(false);
      return;
    }
    void fetchTasks({ silent: false });
    return () => {
      abortRef.current?.abort();
    };
  }, [gateway, parentSessionId, fetchTasks]);

  // Refresh immediately when parent transcript sees delegation tool calls/notices or child sessions change.
  useEffect(() => {
    if (!gateway || !parentSessionId || (!syncSignal && !externalSyncKey)) return;
    void fetchTasks({ silent: true });
  }, [gateway, parentSessionId, syncSignal, externalSyncKey, fetchTasks]);

  const activeCount = useMemo(
    () => tasks.reduce((count, task) => count + (isActiveDelegatedTask(task) ? 1 : 0), 0),
    [tasks],
  );
  const hasActiveDelegations = activeCount > 0;

  // Poll gently only while active delegations exist.
  useEffect(() => {
    if (!gateway || !parentSessionId || !hasActiveDelegations || pollIntervalMs <= 0) return;
    const timer = setInterval(() => {
      void fetchTasks({ silent: true });
    }, pollIntervalMs);
    return () => clearInterval(timer);
  }, [gateway, parentSessionId, hasActiveDelegations, pollIntervalMs, fetchTasks]);

  const cancelTask = useCallback(
    async (taskId: string): Promise<DelegatedTaskCancelResult | null> => {
      if (!gateway) return null;
      setCancellingTaskIds((prev) => {
        const next = new Set(prev);
        next.add(taskId);
        return next;
      });
      try {
        const { result } = await gateway.cancelDelegation(taskId);
        setTasks((prev) =>
          prev.map((task) =>
            task.taskId === taskId
              ? {
                  ...task,
                  status: result.status,
                  workState:
                    result.status === "completed" || result.status === "failed" || result.status === "cancelled"
                      ? "result_available"
                      : task.workState,
                }
              : task,
          ),
        );
        void fetchTasks({ silent: true });
        return result;
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
        return null;
      } finally {
        setCancellingTaskIds((prev) => {
          if (!prev.has(taskId)) return prev;
          const next = new Set(prev);
          next.delete(taskId);
          return next;
        });
      }
    },
    [gateway, fetchTasks],
  );

  const refresh = useCallback(() => fetchTasks({ silent: false }), [fetchTasks]);

  return {
    tasks,
    isLoading,
    error,
    hasActiveDelegations,
    activeCount,
    cancellingTaskIds,
    refresh,
    cancelTask,
  };
}
