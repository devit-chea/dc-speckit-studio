import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AcpGatewayClient } from "../../acp/gateway-client";
import {
  getSavedHarnessPrefs,
  saveHarnessConfigPref,
  saveHarnessModePref,
} from "../../acp/harness-session-prefs";
import type {
  ProbedHarnessOptions,
  PromptCapabilitiesSummary,
  SessionConfigOption,
  SessionModeState,
} from "../../acp/types";

const probeCache = new Map<string, ProbedHarnessOptions>();

export function clearHarnessProbeCache(): void {
  probeCache.clear();
}

function isModelConfigOption(option: SessionConfigOption | undefined, configId: string): boolean {
  return option?.category === "model" || configId === "model";
}

function optionSupportsValue(option: SessionConfigOption, value: string | boolean): boolean {
  if (option.type === "boolean") return typeof value === "boolean";
  if (option.type !== "select" || typeof value !== "string") return false;
  const choices = option.options.flatMap((entry) => ("group" in entry ? entry.options : [entry]));
  return choices.some((choice) => choice.value === value);
}

/** Drops any pending pre-session config overrides that the newly probed model no longer offers. */
export function pruneUnsupportedPendingConfig(
  pending: Record<string, string | boolean>,
  configOptions: SessionConfigOption[],
): Record<string, string | boolean> {
  const byId = new Map(configOptions.map((opt) => [opt.id, opt]));
  const next: Record<string, string | boolean> = {};
  for (const [id, value] of Object.entries(pending)) {
    const opt = byId.get(id);
    if (!opt) continue;
    if (!optionSupportsValue(opt, value)) continue;
    next[id] = value;
  }
  return next;
}

function savedModelOf(configOptions: Record<string, string | boolean>): string | null {
  const model = configOptions.model;
  return typeof model === "string" && model.trim() ? model.trim() : null;
}

export interface UseHarnessOptionsProbeInput {
  gateway: AcpGatewayClient | null;
  projectId: string;
  agentId: string;
  isAgentAvailable: boolean;
  hasActiveSession: boolean;
}

export interface UseHarnessOptionsProbeResult {
  isLoading: boolean;
  /** True while re-probing dependent options (effort, toggles) after the user picked a different model pre-session. */
  isLoadingDependentControls: boolean;
  modes: SessionModeState | null;
  configOptions: SessionConfigOption[];
  promptCapabilities: PromptCapabilitiesSummary | null;
  pendingModeId: string | null;
  pendingConfigOptions: Record<string, string | boolean>;
  setPendingMode: (modeId: string) => void;
  setPendingConfig: (configId: string, value: string | boolean) => void;
}

/**
 * Triggers a non-persistent background options probe (`GET /v1/acp/agents/:id/options`)
 * when a project is open without an active session, restores the user's saved per-harness
 * Mode / Model / Effort preferences from localStorage, and re-probes model-dependent options
 * whenever the user switches models so unsupported controls hide automatically.
 */
export function useHarnessOptionsProbe({
  gateway,
  projectId,
  agentId,
  isAgentAvailable,
  hasActiveSession,
}: UseHarnessOptionsProbeInput): UseHarnessOptionsProbeResult {
  const baseKey = projectId && agentId ? `${projectId}::${agentId}` : "";
  const initialSaved = useMemo(() => getSavedHarnessPrefs(localStorage, agentId), [agentId]);

  const [selectedModel, setSelectedModel] = useState<string | null>(() => savedModelOf(initialSaved.configOptions));
  const [pendingModeId, setPendingModeId] = useState<string | null>(() => initialSaved.modeId);
  const [pendingConfigOptions, setPendingConfigOptions] = useState<Record<string, string | boolean>>(
    () => initialSaved.configOptions,
  );

  const cacheKey = baseKey ? (selectedModel ? `${baseKey}::model=${selectedModel}` : baseKey) : "";

  const [probed, setProbed] = useState<ProbedHarnessOptions | null>(() =>
    cacheKey ? probeCache.get(cacheKey) ?? probeCache.get(baseKey) ?? null : null,
  );
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isLoadingDependentControls, setIsLoadingDependentControls] = useState<boolean>(false);
  const probedRef = useRef<ProbedHarnessOptions | null>(probed);
  probedRef.current = probed;

  // Reload saved preferences whenever the selected harness, project, or session state switches back to a new chat.
  useEffect(() => {
    if (hasActiveSession) return;
    const saved = getSavedHarnessPrefs(localStorage, agentId);
    const savedModel = savedModelOf(saved.configOptions);
    setSelectedModel(savedModel);
    setPendingModeId(saved.modeId);
    setPendingConfigOptions(saved.configOptions);
    const targetKey = baseKey ? (savedModel ? `${baseKey}::model=${savedModel}` : baseKey) : "";
    setProbed(targetKey ? probeCache.get(targetKey) ?? probeCache.get(baseKey) ?? null : null);
  }, [agentId, baseKey, hasActiveSession]);

  useEffect(() => {
    if (!gateway || !cacheKey || !isAgentAvailable || hasActiveSession) {
      setIsLoading(false);
      setIsLoadingDependentControls(false);
      return;
    }

    const cached = probeCache.get(cacheKey);
    if (cached) {
      setProbed(cached);
      setPendingConfigOptions((prev) => pruneUnsupportedPendingConfig(prev, cached.configOptions));
      setIsLoading(false);
      setIsLoadingDependentControls(false);
      return;
    }

    const controller = new AbortController();
    const isModelRefinement = Boolean(selectedModel && probedRef.current);
    if (isModelRefinement) {
      setIsLoadingDependentControls(true);
    } else {
      setProbed(null);
      setIsLoading(true);
    }

    gateway
      .probeAgentOptions(agentId, projectId, {
        ...(selectedModel ? { model: selectedModel } : {}),
        signal: controller.signal,
      })
      .then((res) => {
        if (controller.signal.aborted) return;
        probeCache.set(cacheKey, res.options);
        setProbed(res.options);
        setPendingConfigOptions((prev) => pruneUnsupportedPendingConfig(prev, res.options.configOptions));
      })
      .catch(() => {
        if (!controller.signal.aborted && !isModelRefinement) setProbed(null);
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsLoading(false);
          setIsLoadingDependentControls(false);
        }
      });

    return () => {
      controller.abort();
    };
  }, [gateway, projectId, agentId, cacheKey, selectedModel, isAgentAvailable, hasActiveSession]);

  const modes = useMemo<SessionModeState | null>(() => {
    if (!probed?.modes) return null;
    if (!pendingModeId) return probed.modes;
    if (!probed.modes.availableModes.some((m) => m.id === pendingModeId)) return probed.modes;
    return { ...probed.modes, currentModeId: pendingModeId };
  }, [probed, pendingModeId]);

  const configOptions = useMemo<SessionConfigOption[]>(() => {
    const base = probed?.configOptions ?? [];
    if (Object.keys(pendingConfigOptions).length === 0) return base;
    return base.map((option) => {
      if (!(option.id in pendingConfigOptions)) return option;
      const override = pendingConfigOptions[option.id];
      if (option.type === "boolean" && typeof override === "boolean") {
        return { ...option, currentValue: override };
      }
      if (option.type === "select" && typeof override === "string" && optionSupportsValue(option, override)) {
        return { ...option, currentValue: override };
      }
      return option;
    });
  }, [probed, pendingConfigOptions]);

  const setPendingMode = useCallback(
    (modeId: string) => {
      setPendingModeId(modeId);
      if (agentId) saveHarnessModePref(localStorage, agentId, modeId);
    },
    [agentId],
  );

  const setPendingConfig = useCallback(
    (configId: string, value: string | boolean) => {
      const matched = probedRef.current?.configOptions.find((opt) => opt.id === configId);
      setPendingConfigOptions((prev) => ({ ...prev, [configId]: value }));
      if (agentId) saveHarnessConfigPref(localStorage, agentId, configId, value);
      if (typeof value === "string" && isModelConfigOption(matched, configId)) {
        setSelectedModel(value);
      }
    },
    [agentId],
  );

  return {
    isLoading,
    isLoadingDependentControls,
    modes,
    configOptions,
    promptCapabilities: probed?.promptCapabilities ?? null,
    pendingModeId,
    pendingConfigOptions,
    setPendingMode,
    setPendingConfig,
  };
}
