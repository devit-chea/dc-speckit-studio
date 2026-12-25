import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Center } from "@astryxdesign/core/Center";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Layout, LayoutContent, LayoutHeader } from "@astryxdesign/core/Layout";
import { Section } from "@astryxdesign/core/Section";
import { Spinner } from "@astryxdesign/core/Spinner";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { VStack } from "@astryxdesign/core/VStack";
import {
  SpecKitRestError,
  fetchSharedSystemDesignCanvas,
  unlockSharedSystemDesignCanvas,
  type ArchitectureViewDocument,
  type CanonicalSystemDesignDocument,
  type SdDiagnostic,
  type ViewDensity,
} from "@speckit-studio/client/browser";
import { Eye, EyeOff, Link2Off, Lock, Moon, Sun } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { formatError } from "../../api";
import { SdCanvas, type SdPendingScenarioLaunch } from "./sd-canvas";
import type { SdViewLayoutSavePayload } from "./sd-canvas-viewport";
import { SdReadonlyElementDrawer } from "./sd-readonly-element-drawer";
import { SdSharedCanvasTopBar } from "./sd-shared-canvas-top-bar";

export interface LocalSharedViewOverride {
  density?: ViewDensity;
  activePerspective?: string;
  isGridVisible?: boolean;
  nodes?: ArchitectureViewDocument["nodes"];
  frames?: ArchitectureViewDocument["frames"];
  notes?: ArchitectureViewDocument["notes"];
}

export interface SharedSdShareMeta {
  id: string;
  label: string | null;
  defaultViewId: string | null;
  expiresAt: string | null;
  isPasswordProtected: boolean;
}

const SESSION_KEY_PREFIX = "sk.sd.share.session.";

/** Non-cryptographic FNV-1a key suffix so raw share tokens are not stored verbatim as sessionStorage keys. */
function storageKeyForShare(shareToken: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < shareToken.length; i += 1) {
    hash ^= shareToken.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `${SESSION_KEY_PREFIX}${(hash >>> 0).toString(16)}`;
}

export function readStoredShareSession(shareToken: string): string | undefined {
  if (!shareToken || typeof window === "undefined") return undefined;
  try {
    const val = window.sessionStorage.getItem(storageKeyForShare(shareToken));
    return val && val.trim().length > 0 ? val : undefined;
  } catch {
    return undefined;
  }
}

export function writeStoredShareSession(shareToken: string, sessionToken: string): void {
  if (!shareToken || typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(storageKeyForShare(shareToken), sessionToken);
  } catch {
    /* ignore storage quota / privacy mode errors */
  }
}

export function clearStoredShareSession(shareToken: string): void {
  if (!shareToken || typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(storageKeyForShare(shareToken));
  } catch {
    /* ignore */
  }
}

/**
 * Resolves the initial architecture view for a shared canvas:
 * 1. Deep-linked `?view=` matching by `id` or `key`
 * 2. Share's `defaultViewId`
 * 3. First available view in `model.views`
 */
export function resolveInitialSharedView(
  model: CanonicalSystemDesignDocument,
  defaultViewId: string | null,
  requestedViewId?: string,
): ArchitectureViewDocument | null {
  const cleaned = requestedViewId?.trim();
  if (cleaned) {
    const match = model.views.find((v) => v.id === cleaned || v.key === cleaned);
    if (match) return match;
  }
  if (defaultViewId) {
    const def = model.views.find((v) => v.id === defaultViewId);
    if (def) return def;
  }
  return model.views[0] ?? null;
}

/** Applies ephemeral viewer overrides on top of a fetched architecture view without mutating the source object. */
export function mergeLocalViewOverride(
  view: ArchitectureViewDocument | null,
  override: LocalSharedViewOverride | undefined,
): ArchitectureViewDocument | null {
  if (!view || !override) return view;
  return {
    ...view,
    ...(override.density !== undefined ? { density: override.density } : {}),
    ...(override.activePerspective !== undefined ? { activePerspective: override.activePerspective } : {}),
    ...(override.isGridVisible !== undefined ? { isGridVisible: override.isGridVisible } : {}),
    ...(override.nodes !== undefined ? { nodes: override.nodes } : {}),
    ...(override.frames !== undefined ? { frames: override.frames } : {}),
    ...(override.notes !== undefined ? { notes: override.notes } : {}),
  };
}

/**
 * Returns true only when an external hash/navigation change supplied a new `view` parameter
 * distinct from the previously observed external `initialViewId` (preventing local view switches
 * from being snapped back when the URL was synced via `history.replaceState`).
 */
export function shouldSyncExternalViewId(
  prevExternalViewId: string | undefined,
  nextExternalViewId: string | undefined,
): boolean {
  const prev = prevExternalViewId?.trim() || undefined;
  const next = nextExternalViewId?.trim() || undefined;
  return Boolean(next) && next !== prev;
}

/** Converts a local SdViewLayoutSavePayload into an updated ephemeral LocalSharedViewOverride entry. */
export function applyLocalLayoutPayload(
  baseView: ArchitectureViewDocument | undefined,
  prev: LocalSharedViewOverride | undefined,
  payload: SdViewLayoutSavePayload,
): LocalSharedViewOverride {
  const next: LocalSharedViewOverride = { ...(prev ?? {}) };
  if (payload.density !== undefined) next.density = payload.density;
  if (payload.activePerspective !== undefined) next.activePerspective = payload.activePerspective;
  if (payload.isGridVisible !== undefined) next.isGridVisible = payload.isGridVisible;
  if (payload.nodes !== undefined) {
    next.nodes = payload.nodes.map((n, idx) => ({
      ...n,
      id: n.id ?? `local_node_${n.elementId ?? n.deploymentNodeId ?? idx}`,
    }));
  }
  if (payload.frames !== undefined) {
    next.frames = payload.frames.map((f, idx) => ({
      ...f,
      id: f.id ?? baseView?.frames[idx]?.id ?? `local_frame_${idx}`,
    }));
  }
  if (payload.notes !== undefined) {
    next.notes = payload.notes.map((n, idx) => ({
      ...n,
      id: n.id ?? baseView?.notes[idx]?.id ?? `local_note_${idx}`,
    }));
  }
  return next;
}

export interface SdSharedCanvasPageProps {
  shareToken: string;
  initialViewId?: string;
  systemDesignUrl: string;
  colorMode: "light" | "dark";
  onToggleColorMode: () => void;
  onSyncView?: (viewId: string) => void;
  onLoadedTitle?: (title: string | null) => void;
  /** Optional deterministic pre-loaded state overrides for SSR/unit tests. */
  initialState?: "loading" | "unavailable" | "password_required" | "granted";
  initialShare?: SharedSdShareMeta | null;
  initialModel?: CanonicalSystemDesignDocument | null;
  initialDiagnostics?: SdDiagnostic[];
  initialSelectedElementId?: string | null;
  initialPasswordError?: string | null;
}

export function SdSharedCanvasPage(props: SdSharedCanvasPageProps) {
  const { shareToken, initialViewId, systemDesignUrl, colorMode, onToggleColorMode, onSyncView, onLoadedTitle } = props;

  const [status, setStatus] = useState<"loading" | "unavailable" | "password_required" | "granted">(
    props.initialState ?? (shareToken ? "loading" : "unavailable"),
  );
  const [shareMeta, setShareMeta] = useState<SharedSdShareMeta | null>(props.initialShare ?? null);
  const [model, setModel] = useState<CanonicalSystemDesignDocument | null>(props.initialModel ?? null);
  const [diagnostics, setDiagnostics] = useState<SdDiagnostic[]>(props.initialDiagnostics ?? []);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const [passwordInput, setPasswordInput] = useState("");
  const [isPasswordVisible, setIsPasswordVisible] = useState(false);
  const [isUnlocking, setIsUnlocking] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(props.initialPasswordError ?? null);

  const [activeViewId, setActiveViewId] = useState<string | null>(() => {
    if (!props.initialModel) return initialViewId ?? null;
    return resolveInitialSharedView(props.initialModel, props.initialShare?.defaultViewId ?? null, initialViewId)?.id ?? null;
  });
  const [selectedElementId, setSelectedElementId] = useState<string | null>(props.initialSelectedElementId ?? null);
  const [isDetailsOpen, setIsDetailsOpen] = useState(Boolean(props.initialSelectedElementId));
  const [localOverridesByViewId, setLocalOverridesByViewId] = useState<Record<string, LocalSharedViewOverride>>({});
  const [pendingPresentFlow, setPendingPresentFlow] = useState<SdPendingScenarioLaunch | null>(null);
  const consumePendingPresentFlow = useCallback(() => setPendingPresentFlow(null), []);
  const [isCompactViewport, setIsCompactViewport] = useState<boolean>(() =>
    typeof window !== "undefined" ? window.innerWidth < 768 : false,
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onResize = () => setIsCompactViewport(window.innerWidth < 768);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // Keep latest callbacks and external route hint in refs so parent re-renders never trigger spurious re-fetches.
  const onSyncViewRef = useRef(onSyncView);
  onSyncViewRef.current = onSyncView;
  const onLoadedTitleRef = useRef(onLoadedTitle);
  onLoadedTitleRef.current = onLoadedTitle;
  const initialViewIdRef = useRef(initialViewId);
  initialViewIdRef.current = initialViewId;
  const lastExternalViewIdRef = useRef<string | undefined>(initialViewId);

  const fetchCanvas = useCallback(
    async (opts: { sessionToken?: string; isRefresh?: boolean } = {}) => {
      if (!shareToken) {
        setStatus("unavailable");
        onLoadedTitleRef.current?.(null);
        return;
      }
      if (opts.isRefresh) {
        setIsRefreshing(true);
      } else {
        setStatus("loading");
      }
      setLoadError(null);

      const sessionToken = opts.sessionToken ?? readStoredShareSession(shareToken);
      try {
        const res = await fetchSharedSystemDesignCanvas(systemDesignUrl, shareToken, {
          ...(sessionToken ? { sessionToken } : {}),
        });
        if (res.access === "password_required") {
          if (sessionToken) clearStoredShareSession(shareToken);
          setModel(null);
          setShareMeta(null);
          setStatus("password_required");
          onLoadedTitleRef.current?.(null);
          return;
        }
        setShareMeta(res.share);
        setModel(res.model);
        setDiagnostics(res.diagnostics);
        setStatus("granted");
        onLoadedTitleRef.current?.(res.model.name);
        if (opts.isRefresh) {
          setLocalOverridesByViewId({});
        }
        setActiveViewId((prev) => {
          const requested = prev ?? initialViewIdRef.current;
          const resolved = resolveInitialSharedView(res.model, res.share.defaultViewId, requested);
          if (resolved) onSyncViewRef.current?.(resolved.id);
          return resolved?.id ?? null;
        });
      } catch (err) {
        if (err instanceof SpecKitRestError && (err.status === 404 || err.code === "share_unavailable")) {
          clearStoredShareSession(shareToken);
          setModel(null);
          setShareMeta(null);
          setStatus("unavailable");
          onLoadedTitleRef.current?.(null);
        } else {
          setLoadError(formatError(err));
          if (!opts.isRefresh) {
            setStatus("unavailable");
          }
        }
      } finally {
        setIsRefreshing(false);
      }
    },
    [shareToken, systemDesignUrl],
  );

  useEffect(() => {
    if (props.initialState !== undefined) return;
    void fetchCanvas();
  }, [props.initialState, fetchCanvas]);

  // Synchronize external hash changes (e.g. browser back/forward) ONLY when initialViewId itself changes.
  useEffect(() => {
    if (!shouldSyncExternalViewId(lastExternalViewIdRef.current, initialViewId)) {
      lastExternalViewIdRef.current = initialViewId;
      return;
    }
    lastExternalViewIdRef.current = initialViewId;
    if (!model || !initialViewId) return;
    const match = model.views.find((v) => v.id === initialViewId || v.key === initialViewId);
    if (match) {
      setActiveViewId(match.id);
    }
  }, [model, initialViewId]);

  const handleUnlockSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!passwordInput.trim() || isUnlocking) {
      setPasswordError("Please enter the password to unlock this shared canvas.");
      return;
    }
    setIsUnlocking(true);
    setPasswordError(null);
    try {
      const res = await unlockSharedSystemDesignCanvas(systemDesignUrl, shareToken, passwordInput);
      writeStoredShareSession(shareToken, res.sessionToken);
      setPasswordInput("");
      await fetchCanvas({ sessionToken: res.sessionToken });
    } catch (err) {
      if (err instanceof SpecKitRestError) {
        if (err.status === 404 || err.code === "share_unavailable") {
          clearStoredShareSession(shareToken);
          setStatus("unavailable");
          onLoadedTitle?.(null);
          return;
        }
        if (err.status === 429) {
          setPasswordError(err.message || "Too many failed password attempts. Please try again later.");
          return;
        }
        if (err.status === 401 || err.code === "invalid_share_password") {
          setPasswordError("Incorrect password. Please try again.");
          return;
        }
      }
      setPasswordError(formatError(err));
    } finally {
      setIsUnlocking(false);
    }
  };

  const baseActiveView = useMemo(() => {
    if (!model) return null;
    if (activeViewId) {
      return model.views.find((v) => v.id === activeViewId || v.key === activeViewId) ?? model.views[0] ?? null;
    }
    return resolveInitialSharedView(model, shareMeta?.defaultViewId ?? null, initialViewId);
  }, [model, activeViewId, shareMeta?.defaultViewId, initialViewId]);

  const effectiveActiveView = useMemo(
    () => (baseActiveView ? mergeLocalViewOverride(baseActiveView, localOverridesByViewId[baseActiveView.id]) : null),
    [baseActiveView, localOverridesByViewId],
  );

  const handleSelectView = useCallback(
    (viewId: string) => {
      if (!model) return;
      const match = model.views.find((v) => v.id === viewId || v.key === viewId);
      if (!match) return;
      setActiveViewId(match.id);
      onSyncViewRef.current?.(match.id);
    },
    [model],
  );

  /** Ephemeral local-only view layout handler: NEVER calls the backend. */
  const handleLocalViewLayout = useCallback(
    async (viewId: string, payload: SdViewLayoutSavePayload) => {
      const baseView = model?.views.find((v) => v.id === viewId);
      setLocalOverridesByViewId((prev) => ({
        ...prev,
        [viewId]: applyLocalLayoutPayload(baseView, prev[viewId], payload),
      }));
    },
    [model?.views],
  );

  const handleNoopApplyOperations = useCallback(async () => undefined, []);

  /** Read-only drill-down: switches ONLY to an existing child view, never creates views. */
  const handleDrillDown = useCallback(
    (elementId: string) => {
      if (!model) return;
      const existing = model.views.find((v) => v.scopeElementId === elementId);
      if (existing) {
        handleSelectView(existing.id);
      }
    },
    [model, handleSelectView],
  );

  /** Read-only scenario jump: switches ONLY to an existing view covering all scenario participants. */
  const handleShowFullScenario = useCallback(
    (flowId: string, beatIndex: number | null) => {
      if (!model) return;
      const flow = model.runtimeFlows.find((f) => f.id === flowId);
      if (!flow) return;
      const neededIds = [...new Set(flow.steps.flatMap((s) => [s.sourceElementId, s.targetElementId]))];
      const matchingExisting =
        model.views.find((v) => v.flowId === flowId) ??
        model.views.find((v) => {
          if (v.viewType === "deployment") return false;
          if (v.nodes.length === 0 && !v.scopeElementId && !v.boundedContextId) return true;
          const nodeIds = new Set(v.nodes.map((n) => n.elementId).filter(Boolean));
          return neededIds.every((id) => nodeIds.has(id));
        });
      if (matchingExisting) {
        setPendingPresentFlow({ flowId, autoPlay: false, startAtBeat: beatIndex, nonce: Date.now() });
        handleSelectView(matchingExisting.id);
      }
    },
    [model, handleSelectView],
  );

  const handleSelectElement = useCallback((elementId: string | null) => {
    setSelectedElementId(elementId);
    setIsDetailsOpen(Boolean(elementId));
  }, []);

  if (status === "loading") {
    return (
      <Center style={{ width: "100vw", height: "100vh", background: "var(--color-background-body)" }}>
        <VStack gap={3} align="center">
          <Spinner />
          <Text type="supporting" color="secondary">
            Loading shared System Design canvas…
          </Text>
        </VStack>
      </Center>
    );
  }

  if (status === "unavailable") {
    return (
      <Center style={{ width: "100vw", height: "100vh", background: "var(--color-background-body)" }}>
        <VStack gap={3} align="center" style={{ maxWidth: 440, padding: "var(--spacing-6)" }}>
          <EmptyState
            icon={<Icon icon={Link2Off} size="lg" color="secondary" />}
            title="This shared canvas is unavailable or has expired"
            description="The link may be invalid, expired, or revoked by its owner. Ask the owner for a fresh share link."
          />
          {loadError && <Banner status="error" title="Connection issue" description={loadError} />}
        </VStack>
      </Center>
    );
  }

  if (status === "password_required") {
    return (
      <Center style={{ width: "100vw", height: "100vh", background: "var(--color-background-body)" }}>
        <Section
          variant="section"
          padding={6}
          style={{
            width: "100%",
            maxWidth: 420,
            borderRadius: "var(--border-radius-lg)",
            border: "1px solid var(--color-border)",
          }}
        >
          <form onSubmit={(e) => void handleUnlockSubmit(e)}>
            <VStack gap={4}>
              <HStack justify="between" align="center">
                <HStack gap={2} align="center">
                  <Icon icon={Lock} size="md" color="accent" />
                  <Heading level={2}>
                    Password required
                  </Heading>
                </HStack>
                <IconButton
                  label={colorMode === "dark" ? "Switch to light mode" : "Switch to dark mode"}
                  size="sm"
                  variant="ghost"
                  icon={<Icon icon={colorMode === "dark" ? Sun : Moon} size="sm" />}
                  onClick={onToggleColorMode}
                />
              </HStack>

              <Text type="supporting" color="secondary">
                Enter the password provided by the owner to view this shared System Design canvas.
              </Text>

              {passwordError && <Banner status="error" title="Unable to unlock" description={passwordError} />}

              <HStack gap={1.5} align="end">
                <VStack gap={1} style={{ flex: 1 }}>
                  <TextInput
                    label="Password"
                    type={isPasswordVisible ? "text" : "password"}
                    placeholder="Enter share password"
                    value={passwordInput}
                    isDisabled={isUnlocking}
                    onChange={setPasswordInput}
                  />
                </VStack>
                <IconButton
                  label={isPasswordVisible ? "Hide password" : "Show password"}
                  tooltip={isPasswordVisible ? "Hide password" : "Show password"}
                  variant="ghost"
                  size="sm"
                  icon={<Icon icon={isPasswordVisible ? EyeOff : Eye} size="sm" />}
                  onClick={() => setIsPasswordVisible((v) => !v)}
                />
              </HStack>

              <Button
                label={isUnlocking ? "Unlocking…" : "Unlock canvas"}
                variant="primary"
                type="submit"
                isDisabled={isUnlocking}
              />
            </VStack>
          </form>
        </Section>
      </Center>
    );
  }

  if (!model) {
    return null;
  }

  return (
    <div style={{ width: "100vw", height: "100vh", display: "flex", flexDirection: "column" }}>
      <Layout
        header={
          <LayoutHeader padding={0}>
            <SdSharedCanvasTopBar
              model={model}
              activeView={effectiveActiveView}
              shareLabel={shareMeta?.label}
              colorMode={colorMode}
              isRefreshing={isRefreshing}
              isDetailsOpen={isDetailsOpen}
              hasSelectedElement={Boolean(selectedElementId)}
              onSelectView={handleSelectView}
              onSelectElement={(id) => handleSelectElement(id)}
              onResetDrilldown={() => {
                if (model.views[0]) handleSelectView(model.views[0].id);
              }}
              onToggleDetails={() => setIsDetailsOpen((v) => !v)}
              onRefresh={() => void fetchCanvas({ isRefresh: true })}
              onToggleColorMode={onToggleColorMode}
            />
          </LayoutHeader>
        }
        content={
          <LayoutContent padding={0} isScrollable={false}>
            <div style={{ width: "100%", height: "100%", display: "flex", minHeight: 0, position: "relative" }}>
              <div style={{ flex: 1, minWidth: 0, height: "100%", display: "flex", flexDirection: "column" }}>
                {loadError && <Banner status="error" title="Refresh failed" description={loadError} />}
                {model.views.length === 0 && model.elements.length === 0 ? (
                  <Center style={{ flex: 1 }}>
                    <EmptyState
                      title="This architecture canvas is currently empty"
                      description="The owner has not added any elements or architecture views to this System Design project yet."
                    />
                  </Center>
                ) : (
                  <SdCanvas
                    model={model}
                    activeView={effectiveActiveView}
                    diagnostics={diagnostics}
                    selectedElementId={selectedElementId}
                    isReadonly
                    allowLocalExploration
                    pendingPresentFlow={pendingPresentFlow}
                    onConsumePendingPresentFlow={consumePendingPresentFlow}
                    onShowFullScenario={handleShowFullScenario}
                    onSelectElement={handleSelectElement}
                    onSelectView={handleSelectView}
                    onDrillDown={handleDrillDown}
                    onSaveViewLayout={handleLocalViewLayout}
                    onApplyOperations={handleNoopApplyOperations}
                  />
                )}
              </div>

              {isDetailsOpen && selectedElementId && (
                <div
                  style={
                    isCompactViewport
                      ? {
                          position: "absolute",
                          top: 0,
                          right: 0,
                          bottom: 0,
                          zIndex: 20,
                          maxWidth: "min(340px, 90vw)",
                          display: "flex",
                          boxShadow: "var(--shadow-lg)",
                        }
                      : { display: "flex", height: "100%" }
                  }
                >
                  <SdReadonlyElementDrawer
                    model={model}
                    selectedElementId={selectedElementId}
                    diagnostics={diagnostics}
                    onSelectElement={(id) => handleSelectElement(id)}
                    onClose={() => setIsDetailsOpen(false)}
                  />
                </div>
              )}
            </div>
          </LayoutContent>
        }
      />
    </div>
  );
}
