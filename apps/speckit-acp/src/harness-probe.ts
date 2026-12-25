import {
  client,
  methods,
  PROTOCOL_VERSION,
  type SessionConfigOption,
  type SessionModeState,
} from "@agentclientprotocol/sdk";
import type { AgentSpec } from "./agents.js";
import type { PromptCapabilitiesSummary } from "./protocol.js";
import {
  GATEWAY_VERSION,
  readPromptCapabilities,
  readReopenCapabilities,
  type AgentConnector,
} from "./session.js";

export interface ProbedHarnessOptions {
  agentId: string;
  modes: SessionModeState | null;
  configOptions: SessionConfigOption[];
  promptCapabilities: PromptCapabilitiesSummary;
}

export interface HarnessOptionsProbeOptions {
  connector: AgentConnector;
  timeoutMs?: number;
  cacheTtlMs?: number;
  nowMs?: () => number;
  log?: (message: string, details: Record<string, unknown>) => void;
}

const DEFAULT_PROBE_TIMEOUT_MS = 20_000;
const DEFAULT_CACHE_TTL_MS = 5 * 60_000;
const DELETE_CLEANUP_TIMEOUT_MS = 3_000;

interface CacheEntry {
  options: ProbedHarnessOptions;
  fetchedAtMs: number;
}

function invokeConnector(connector: AgentConnector, spec: AgentSpec, cwd: string) {
  return typeof connector === "function" ? connector(spec, cwd) : connector.connect(spec, cwd);
}

/**
 * Ephemerally probes an ACP harness (`initialize` + `session/new`, followed by best-effort
 * `session/delete` + process teardown) so the composer can display real modes, models,
 * effort levels, and image capabilities before the user starts a persistent session.
 */
export class HarnessOptionsProbe {
  private readonly timeoutMs: number;
  private readonly cacheTtlMs: number;
  private readonly nowMs: () => number;
  private readonly cache = new Map<string, CacheEntry>();
  private readonly inFlight = new Map<string, Promise<ProbedHarnessOptions>>();
  private readonly activeCleanups = new Set<() => void>();
  private isClosed = false;

  constructor(private readonly options: HarnessOptionsProbeOptions) {
    this.timeoutMs = options.timeoutMs ?? DEFAULT_PROBE_TIMEOUT_MS;
    this.cacheTtlMs = options.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS;
    this.nowMs = options.nowMs ?? (() => Date.now());
  }

  async probe(
    spec: AgentSpec,
    cwd: string,
    opts: { refresh?: boolean; model?: string } = {},
  ): Promise<ProbedHarnessOptions> {
    const model = opts.model?.trim() || undefined;
    const key = model ? `${spec.id}::${cwd}::model=${model}` : `${spec.id}::${cwd}`;
    const now = this.nowMs();
    const cached = this.cache.get(key);
    if (!opts.refresh && cached && now - cached.fetchedAtMs < this.cacheTtlMs) {
      return cached.options;
    }

    const existing = this.inFlight.get(key);
    if (existing) return existing;

    const task = this.runProbe(spec, cwd, key, model).finally(() => {
      if (this.inFlight.get(key) === task) {
        this.inFlight.delete(key);
      }
    });
    this.inFlight.set(key, task);
    return task;
  }

  invalidate(agentId?: string): void {
    if (agentId === undefined) {
      this.cache.clear();
      return;
    }
    const prefix = `${agentId}::`;
    for (const key of this.cache.keys()) {
      if (key.startsWith(prefix)) this.cache.delete(key);
    }
  }

  close(): void {
    this.isClosed = true;
    for (const cleanup of this.activeCleanups) {
      try {
        cleanup();
      } catch {
        // Ignore teardown errors during shutdown.
      }
    }
    this.activeCleanups.clear();
  }

  private async runProbe(
    spec: AgentSpec,
    cwd: string,
    key: string,
    requestedModel?: string,
  ): Promise<ProbedHarnessOptions> {
    if (this.isClosed) {
      return { agentId: spec.id, modes: null, configOptions: [], promptCapabilities: { image: false, steering: false } };
    }

    const link = await invokeConnector(this.options.connector, spec, cwd);
    const controller = new AbortController();
    const cleanup = () => {
      controller.abort();
      link.dispose();
    };
    this.activeCleanups.add(cleanup);

    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    timer.unref();

    try {
      const app = client({ name: "speckit-acp-probe" });
      const connection = link.kind === "stream" ? app.connect(link.stream) : app.connect(link.agent);
      const signal = { cancellationSignal: controller.signal };

      const init = await connection.agent.request(
        methods.agent.initialize,
        {
          protocolVersion: PROTOCOL_VERSION,
          clientCapabilities: {},
          clientInfo: { name: "speckit-acp", title: "Spec Kit Studio", version: GATEWAY_VERSION },
        },
        signal,
      );

      const promptCapabilities = readPromptCapabilities(init.agentCapabilities, spec, init.agentInfo);
      const reopenCaps = readReopenCapabilities(init.agentCapabilities);

      const created = await connection.agent.request(
        methods.agent.session.new,
        { cwd, mcpServers: [] },
        signal,
      );

      let configOptions = created.configOptions ?? [];

      // If a specific model was requested, switch to it on the throwaway probe session so the harness
      // returns the exact dependent options (effort, fast mode, toggles) supported by that model.
      if (requestedModel && created.sessionId) {
        const modelOpt = configOptions.find(
          (opt) => opt.type === "select" && (opt.category === "model" || opt.id === "model"),
        );
        if (modelOpt && modelOpt.type === "select" && modelOpt.currentValue !== requestedModel) {
          const choices = modelOpt.options.flatMap((entry) => ("group" in entry ? entry.options : [entry]));
          if (choices.some((choice) => choice.value === requestedModel)) {
            try {
              const updated = await connection.agent.request(
                methods.agent.session.setConfigOption,
                { sessionId: created.sessionId, configId: modelOpt.id, value: requestedModel },
                signal,
              );
              if (updated.configOptions) configOptions = updated.configOptions;
            } catch {
              // Keep base configOptions if the harness declines switching on the throwaway session.
            }
          }
        }
      }

      const probed: ProbedHarnessOptions = {
        agentId: spec.id,
        modes: created.modes ?? null,
        configOptions,
        promptCapabilities,
      };

      // Best-effort delete of the throwaway probe conversation if the harness supports session/delete.
      if (reopenCaps.canDelete && created.sessionId && !this.isClosed) {
        try {
          await connection.agent.request(
            methods.agent.session.delete,
            { sessionId: created.sessionId },
            { cancellationSignal: AbortSignal.timeout(DELETE_CLEANUP_TIMEOUT_MS) },
          );
        } catch {
          // Non-fatal: some harnesses reject deleting an empty 0-turn session.
        }
      }

      this.cache.set(key, { options: probed, fetchedAtMs: this.nowMs() });
      return probed;
    } catch (error) {
      this.options.log?.("background harness options probe failed", {
        agentId: spec.id,
        reason: error instanceof Error ? error.message : String(error),
      });
      throw error;
    } finally {
      clearTimeout(timer);
      this.activeCleanups.delete(cleanup);
      link.dispose();
    }
  }
}
