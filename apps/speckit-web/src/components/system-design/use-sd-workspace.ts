import type {
  ArchitectureViewDocument,
  BrowserSystemDesignClient,
  CanonicalSystemDesignDocument,
  SdDiagnostic,
  SdDiagnosticsSummary,
  SdProposalDocument,
  SdSnapshotSummary,
  SystemDesignMutationOp,
  WaivedSdDiagnostic,
} from "@speckit-studio/client/browser";
import { useCallback, useEffect, useRef, useState } from "react";
import { formatError } from "../../api";

interface UndoEntry {
  forward: SystemDesignMutationOp[];
  inverse: SystemDesignMutationOp[];
  label: string;
}

/**
 * Per-view monotonic request sequencer guaranteeing latest-wins reconciliation
 * so stale out-of-order HTTP save responses never overwrite newer view layouts.
 */
export function createViewSaveSequencer() {
  const seqByKey = new Map<string, number>();
  return {
    next(key: string): number {
      const seq = (seqByKey.get(key) ?? 0) + 1;
      seqByKey.set(key, seq);
      return seq;
    },
    isLatest(key: string, seq: number): boolean {
      return seqByKey.get(key) === seq;
    },
  };
}

export function useSdWorkspace(client: BrowserSystemDesignClient | null, projectId: string | null) {
  const [model, setModel] = useState<CanonicalSystemDesignDocument | null>(null);
  const [diagnostics, setDiagnostics] = useState<SdDiagnostic[]>([]);
  const [waivedDiagnostics, setWaivedDiagnostics] = useState<WaivedSdDiagnostic[]>([]);
  const [diagnosticsSummary, setDiagnosticsSummary] = useState<SdDiagnosticsSummary>({ errors: 0, warnings: 0, waived: 0 });
  const [proposals, setProposals] = useState<SdProposalDocument[]>([]);
  const [snapshots, setSnapshots] = useState<SdSnapshotSummary[]>([]);
  const [isLoading, setIsLoading] = useState(() => Boolean(client && projectId));
  const [error, setError] = useState<string | null>(null);
  const [loadedProjectId, setLoadedProjectId] = useState<string | null>(null);
  const [undoStack, setUndoStack] = useState<UndoEntry[]>([]);
  const [redoStack, setRedoStack] = useState<UndoEntry[]>([]);
  const loadGenRef = useRef(0);
  const viewSaveSequencerRef = useRef(createViewSaveSequencer());

  const refresh = useCallback(async () => {
    if (!client || !projectId) {
      setModel(null);
      setDiagnostics([]);
      setWaivedDiagnostics([]);
      setProposals([]);
      setSnapshots([]);
      setLoadedProjectId(null);
      setIsLoading(false);
      setError(null);
      return;
    }
    const gen = ++loadGenRef.current;
    setIsLoading(true);
    setError(null);
    try {
      const [modelRes, diagRes, propRes, snapRes] = await Promise.all([
        client.getSystemDesignModel(projectId),
        client.getSystemDesignDiagnostics(projectId),
        client.listSystemDesignProposals(projectId),
        client.listSystemDesignSnapshots(projectId),
      ]);
      if (gen !== loadGenRef.current) return;
      setModel(modelRes.model);
      setDiagnostics(diagRes.diagnostics);
      setWaivedDiagnostics(diagRes.waivedDiagnostics ?? []);
      setDiagnosticsSummary(diagRes.summary);
      setProposals(propRes.proposals);
      setSnapshots(snapRes.snapshots);
      setLoadedProjectId(projectId);
    } catch (err) {
      if (gen !== loadGenRef.current) return;
      setError(formatError(err));
      setLoadedProjectId(projectId);
    } finally {
      if (gen === loadGenRef.current) setIsLoading(false);
    }
  }, [client, projectId]);

  useEffect(() => {
    setUndoStack([]);
    setRedoStack([]);
    void refresh();
  }, [refresh]);

  const refreshProposals = useCallback(async () => {
    if (!client || !projectId) return;
    try {
      const res = await client.listSystemDesignProposals(projectId);
      setProposals(res.proposals);
    } catch {
      // ignore transient refresh failure
    }
  }, [client, projectId]);

  const applyOperations = useCallback(
    async (
      operations: SystemDesignMutationOp[],
      opts: { label?: string; confirmDestructive?: boolean } = {},
    ) => {
      if (!client || !projectId || !model) return null;
      const res = await client.applySystemDesignBatch(projectId, {
        expectedRevision: model.revision,
        operations,
        confirmDestructive: opts.confirmDestructive ?? false,
      });
      setModel(res.model);
      const diag = await client.getSystemDesignDiagnostics(projectId);
      setDiagnostics(diag.diagnostics);
      setWaivedDiagnostics(diag.waivedDiagnostics ?? []);
      setDiagnosticsSummary(diag.summary);
      if (res.inverseOperations.length > 0) {
        setUndoStack((prev) => [
          ...prev.slice(-29),
          { forward: operations, inverse: res.inverseOperations, label: opts.label ?? "Edit architecture" },
        ]);
        setRedoStack([]);
      }
      return res;
    },
    [client, projectId, model],
  );

  const undo = useCallback(async () => {
    if (!client || !projectId || !model || undoStack.length === 0) return;
    const top = undoStack[undoStack.length - 1]!;
    const res = await client.applySystemDesignBatch(projectId, {
      expectedRevision: model.revision,
      operations: top.inverse,
      confirmDestructive: true,
    });
    setModel(res.model);
    const diag = await client.getSystemDesignDiagnostics(projectId);
    setDiagnostics(diag.diagnostics);
    setDiagnosticsSummary(diag.summary);
    setUndoStack((prev) => prev.slice(0, -1));
    setRedoStack((prev) => [...prev, top]);
  }, [client, projectId, model, undoStack]);

  const redo = useCallback(async () => {
    if (!client || !projectId || !model || redoStack.length === 0) return;
    const top = redoStack[redoStack.length - 1]!;
    const res = await client.applySystemDesignBatch(projectId, {
      expectedRevision: model.revision,
      operations: top.forward,
      confirmDestructive: true,
    });
    setModel(res.model);
    const diag = await client.getSystemDesignDiagnostics(projectId);
    setDiagnostics(diag.diagnostics);
    setDiagnosticsSummary(diag.summary);
    setRedoStack((prev) => prev.slice(0, -1));
    setUndoStack((prev) => [...prev, top]);
  }, [client, projectId, model, redoStack]);

  const applyProposal = useCallback(
    async (proposalId: string, selectedIndices?: number[], confirmDestructive = true) => {
      if (!client || !projectId || !model) return;
      const proposal = proposals.find((p) => p.id === proposalId);
      const res = await client.applySystemDesignProposal(projectId, proposalId, {
        expectedRevision: model.revision,
        selectedIndices,
        confirmDestructive,
      });
      setModel(res.model);
      if (res.inverseOperations.length > 0 && proposal) {
        const appliedOps = selectedIndices
          ? selectedIndices.map((i) => proposal.operations[i]!).filter(Boolean)
          : proposal.operations;
        setUndoStack((prev) => [
          ...prev.slice(-29),
          { forward: appliedOps, inverse: res.inverseOperations, label: `Proposal: ${proposal.title}` },
        ]);
        setRedoStack([]);
      }
      await refresh();
    },
    [client, projectId, model, proposals, refresh],
  );

  const rejectProposal = useCallback(
    async (proposalId: string) => {
      if (!client || !projectId) return;
      await client.rejectSystemDesignProposal(projectId, proposalId);
      await refreshProposals();
    },
    [client, projectId, refreshProposals],
  );

  const saveViewLayout = useCallback(
    async (viewId: string, payload: Parameters<BrowserSystemDesignClient["saveSystemDesignView"]>[2]) => {
      if (!client || !projectId) return null;
      const saveKey = `${projectId}:${viewId}`;
      const reqSeq = viewSaveSequencerRef.current.next(saveKey);
      const res = await client.saveSystemDesignView(projectId, viewId, payload);
      // Latest-wins guard: ignore stale out-of-order responses if a newer save was already issued for this view.
      if (!viewSaveSequencerRef.current.isLatest(saveKey, reqSeq)) {
        return res.view;
      }
      setModel((prev) =>
        prev && prev.projectId === projectId
          ? {
              ...prev,
              views: prev.views.map((v): ArchitectureViewDocument => (v.id === viewId ? res.view : v)),
            }
          : prev,
      );
      return res.view;
    },
    [client, projectId],
  );

  const isProjectPending = Boolean(client && projectId) && loadedProjectId !== projectId;
  const effectiveModel = model && model.projectId === projectId ? model : null;
  const effectiveError = loadedProjectId === projectId ? error : null;

  return {
    model: effectiveModel,
    diagnostics,
    waivedDiagnostics,
    diagnosticsSummary,
    proposals,
    snapshots,
    isLoading: isLoading || isProjectPending,
    error: effectiveError,
    canUndo: undoStack.length > 0,
    canRedo: redoStack.length > 0,
    undoLabel: undoStack[undoStack.length - 1]?.label ?? null,
    refresh,
    refreshProposals,
    applyOperations,
    undo,
    redo,
    applyProposal,
    rejectProposal,
    saveViewLayout,
  };
}
