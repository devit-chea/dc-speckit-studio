import type {
  BlastRadiusSummary,
  BrowserErdClient,
  CanonicalSchemaDocument,
  ChangeProposalDocument,
  ErdDiagnostic,
  SchemaMutationOp,
  SchemaSnapshotSummary,
  SubDiagramDocument,
  SubDiagramSummary,
} from "@speckit-studio/client/browser";
import { SpecKitRestError } from "@speckit-studio/client/browser";
import { useCallback, useEffect, useRef, useState } from "react";
import { formatError } from "../../api";

export interface UndoStep {
  label: string;
  forwardOps: SchemaMutationOp[];
  inverseOps: SchemaMutationOp[];
}

export interface PendingBlastConfirmation {
  label: string;
  operations: SchemaMutationOp[];
  blastRadius: BlastRadiusSummary;
  onAfterApply?: () => void;
}

const MAX_UNDO_STACK = 50;

export function useErdWorkspace(
  client: BrowserErdClient,
  projectId: string,
  initialDiagramId?: string,
) {
  const [schema, setSchema] = useState<CanonicalSchemaDocument | null>(null);
  const [diagrams, setDiagrams] = useState<SubDiagramSummary[]>([]);
  const [activeDiagram, setActiveDiagram] = useState<SubDiagramDocument | null>(null);
  const [diagnostics, setDiagnostics] = useState<ErdDiagnostic[]>([]);
  const [snapshots, setSnapshots] = useState<SchemaSnapshotSummary[]>([]);
  const [proposals, setProposals] = useState<ChangeProposalDocument[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conflictMessage, setConflictMessage] = useState<string | null>(null);
  const [undoStack, setUndoStack] = useState<UndoStep[]>([]);
  const [redoStack, setRedoStack] = useState<UndoStep[]>([]);
  const [pendingConfirm, setPendingConfirm] = useState<PendingBlastConfirmation | null>(null);
  const saveDiagramSeqRef = useRef(0);
  const loadDiagramSeqRef = useRef(0);

  const loadDiagram = useCallback(
    async (diagramId: string) => {
      saveDiagramSeqRef.current += 1;
      const seq = ++loadDiagramSeqRef.current;
      const res = await client.getErdDiagram(projectId, diagramId);
      if (seq === loadDiagramSeqRef.current) {
        setActiveDiagram(res.diagram);
      }
      return res.diagram;
    },
    [client, projectId],
  );

  const reloadAll = useCallback(
    async (preferDiagramId?: string) => {
      saveDiagramSeqRef.current += 1;
      const seq = ++loadDiagramSeqRef.current;
      setIsLoading(true);
      setError(null);
      setConflictMessage(null);
      try {
        const [schemaRes, diagRes, diagListRes, snapRes, propRes] = await Promise.all([
          client.getErdSchema(projectId),
          client.getErdDiagnostics(projectId),
          client.listErdDiagrams(projectId),
          client.listErdSnapshots(projectId).catch(() => ({ ok: true as const, snapshots: [] as SchemaSnapshotSummary[] })),
          client.listErdProposals(projectId).catch(() => ({ ok: true as const, proposals: [] as ChangeProposalDocument[] })),
        ]);
        setSchema(schemaRes.schema);
        setDiagnostics(diagRes.diagnostics);
        setDiagrams(diagListRes.diagrams);
        setSnapshots(snapRes.snapshots);
        setProposals(propRes.proposals);

        const targetDiagramId =
          preferDiagramId ??
          (initialDiagramId && diagListRes.diagrams.some((d) => d.id === initialDiagramId)
            ? initialDiagramId
            : diagListRes.diagrams[0]?.id);
        if (targetDiagramId) {
          const d = await client.getErdDiagram(projectId, targetDiagramId);
          if (seq === loadDiagramSeqRef.current) {
            setActiveDiagram(d.diagram);
          }
        } else if (seq === loadDiagramSeqRef.current) {
          setActiveDiagram(null);
        }
      } catch (e) {
        setError(formatError(e));
      } finally {
        setIsLoading(false);
      }
    },
    [client, projectId, initialDiagramId],
  );

  useEffect(() => {
    setUndoStack([]);
    setRedoStack([]);
    setPendingConfirm(null);
    void reloadAll();
  }, [reloadAll]);

  const applyOperations = useCallback(
    async (
      operations: SchemaMutationOp[],
      label: string,
      opts: { confirm?: boolean; recordUndo?: boolean; onAfterApply?: () => void } = {},
    ): Promise<boolean> => {
      if (!schema) return false;
      setIsSaving(true);
      setError(null);
      try {
        const res = await client.applyErdSchemaBatch(projectId, {
          expectedRevision: schema.revision,
          operations,
          ...(opts.confirm ? { confirm: true } : {}),
        });
        setSchema(res.schema);
        setDiagnostics(res.diagnostics);
        setConflictMessage(null);
        if (opts.recordUndo !== false && res.inverseOperations.length > 0) {
          setUndoStack((prev) => [...prev.slice(-(MAX_UNDO_STACK - 1)), { label, forwardOps: operations, inverseOps: res.inverseOperations }]);
          setRedoStack([]);
        }
        // Refresh active diagram so added/removed tables stay synchronized
        if (activeDiagram) {
          const freshDiag = await client.getErdDiagram(projectId, activeDiagram.id);
          setActiveDiagram(freshDiag.diagram);
        }
        opts.onAfterApply?.();
        return true;
      } catch (e) {
        if (e instanceof SpecKitRestError) {
          if (e.code === "version_conflict") {
            setConflictMessage(
              "This Schema Project was modified in another tab or session. Reload the latest revision to avoid overwriting changes.",
            );
            return false;
          }
          if (e.code === "confirmation_required") {
            const details =
              e.body && typeof e.body === "object" && "error" in e.body
                ? (e.body as { error?: { details?: { blastRadius?: BlastRadiusSummary } } }).error?.details
                : undefined;
            setPendingConfirm({
              label,
              operations,
              blastRadius: details?.blastRadius ?? {
                affectedTables: [],
                affectedRelationships: [],
                affectedIndexes: [],
                affectedSubDiagrams: [],
                destructiveCount: 1,
              },
              onAfterApply: opts.onAfterApply,
            });
            return false;
          }
        }
        setError(formatError(e));
        return false;
      } finally {
        setIsSaving(false);
      }
    },
    [client, projectId, schema, activeDiagram],
  );

  const confirmPendingMutation = useCallback(async () => {
    if (!pendingConfirm) return;
    const next = pendingConfirm;
    setPendingConfirm(null);
    await applyOperations(next.operations, next.label, { confirm: true, onAfterApply: next.onAfterApply });
  }, [pendingConfirm, applyOperations]);

  const undo = useCallback(async () => {
    if (!schema || undoStack.length === 0) return;
    const step = undoStack[undoStack.length - 1]!;
    const ok = await applyOperations(step.inverseOps, `Undo: ${step.label}`, { confirm: true, recordUndo: false });
    if (ok) {
      setUndoStack((prev) => prev.slice(0, -1));
      setRedoStack((prev) => [...prev.slice(-(MAX_UNDO_STACK - 1)), step]);
    }
  }, [schema, undoStack, applyOperations]);

  const redo = useCallback(async () => {
    if (!schema || redoStack.length === 0) return;
    const step = redoStack[redoStack.length - 1]!;
    const ok = await applyOperations(step.forwardOps, `Redo: ${step.label}`, { confirm: true, recordUndo: false });
    if (ok) {
      setRedoStack((prev) => prev.slice(0, -1));
      setUndoStack((prev) => [...prev.slice(-(MAX_UNDO_STACK - 1)), step]);
    }
  }, [schema, redoStack, applyOperations]);

  const pushUndoStep = useCallback((step: UndoStep) => {
    setUndoStack((prev) => [...prev.slice(-(MAX_UNDO_STACK - 1)), step]);
    setRedoStack([]);
  }, []);

  const saveActiveDiagram = useCallback(
    async (updated: SubDiagramDocument) => {
      const seq = ++saveDiagramSeqRef.current;
      setActiveDiagram(updated);
      setIsSaving(true);
      try {
        const res = await client.saveErdDiagram(projectId, updated.id, {
          name: updated.name,
          description: updated.description,
          mode: updated.mode,
          domainIds: updated.domainIds,
          density: updated.density,
          isGridVisible: updated.isGridVisible,
          isSnapToGrid: updated.isSnapToGrid,
          nodes: updated.nodes,
          domainFrames: updated.domainFrames,
          notes: updated.notes,
          edgeWaypoints: updated.edgeWaypoints,
          viewport: updated.viewport,
        });
        if (seq === saveDiagramSeqRef.current) {
          setActiveDiagram(res.diagram);
        }
        setDiagrams((prev) =>
          prev.map((d) => (d.id === res.diagram.id ? { ...d, name: res.diagram.name, tableCount: res.diagram.nodes.length, updatedAt: res.diagram.updatedAt } : d)),
        );
      } catch (e) {
        if (seq === saveDiagramSeqRef.current) {
          setError(formatError(e));
        }
      } finally {
        if (seq === saveDiagramSeqRef.current) {
          setIsSaving(false);
        }
      }
    },
    [client, projectId],
  );

  const refreshProposals = useCallback(async () => {
    try {
      const res = await client.listErdProposals(projectId);
      setProposals(res.proposals);
    } catch {
      // Ignore transient poll errors
    }
  }, [client, projectId]);

  const refreshSnapshots = useCallback(async () => {
    try {
      const res = await client.listErdSnapshots(projectId);
      setSnapshots(res.snapshots);
    } catch {
      // Ignore transient poll errors
    }
  }, [client, projectId]);

  return {
    schema,
    diagrams,
    activeDiagram,
    diagnostics,
    snapshots,
    proposals,
    isLoading,
    isSaving,
    error,
    conflictMessage,
    canUndo: undoStack.length > 0,
    canRedo: redoStack.length > 0,
    pendingConfirm,
    setPendingConfirm,
    reloadAll,
    loadDiagram,
    applyOperations,
    confirmPendingMutation,
    undo,
    redo,
    pushUndoStep,
    saveActiveDiagram,
    refreshProposals,
    refreshSnapshots,
    setError,
  };
}
