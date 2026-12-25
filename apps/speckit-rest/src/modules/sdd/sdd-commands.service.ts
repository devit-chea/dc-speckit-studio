import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Inject, Injectable } from "@nestjs/common";
import {
  COMMAND_NAME_RE,
  buildTransientWorkflowYaml,
  childEnv,
  runProcess,
  statusFor,
  toBool,
  toEnvelope,
  type Envelope,
} from "@speckit-studio/specify-cli";
import { APP_CONFIG_KEY, type Config } from "../../common/config.js";
import { ApiError, badRequest } from "../../common/errors.js";
import { httpResponse } from "../../common/http-response.js";
import { KeyedMutex } from "../../common/mutex.js";
import { JobStore } from "../jobs/job-store.service.js";
import { ProjectRegistry } from "../projects/project-registry.service.js";
import { resolveProjectSettings } from "../projects/project-settings.helpers.js";
import { TelemetryService } from "../telemetry/telemetry.service.js";
import {
  optionalId,
  optionalInt,
  optionalString,
  rejectUnknownKeys,
  requireBodyObj,
  requireInitialized,
  requireString,
  resolveFeatureDir,
} from "./sdd-parsers.js";

const DISPATCH_KEYS = new Set([
  "args",
  "prompt",
  "feature",
  "integration",
  "model",
  "reasoning_effort",
  "context_size",
  "capture",
  "stream",
  "timeout",
  "sync",
]);

@Injectable()
export class SddCommandsService {
  constructor(
    @Inject(APP_CONFIG_KEY) private readonly config: Config,
    @Inject(ProjectRegistry) private readonly projects: ProjectRegistry,
    @Inject(KeyedMutex) private readonly mutex: KeyedMutex,
    @Inject(JobStore) private readonly jobs: JobStore,
    @Inject(TelemetryService) private readonly telemetry: TelemetryService,
  ) {}

  async ensureWritable(): Promise<void> {
    if (this.config.readonly) {
      throw new ApiError(403, "read_only_mode", "Server is running in read-only mode");
    }
  }

  buildDispatcher(params: {
    kind: "command" | "prompt";
    commandName?: string;
    projectDir: string;
    inputValue: string;
    feature?: string;
    integration: string;
    model?: string;
    reasoningEffort?: string;
    contextSize?: string;
    stream: boolean;
    capture: boolean;
    timeout?: number;
    onComplete?: (env: Envelope) => void;
  }) {
    const useCapture = params.stream ? false : params.capture;
    const expectJson = !params.stream;
    const yaml = buildTransientWorkflowYaml({
      kind: params.kind,
      ...(params.commandName ? { command: params.commandName } : {}),
      integration: params.integration,
      ...(params.model ? { model: params.model } : {}),
      ...(params.reasoningEffort ? { reasoningEffort: params.reasoningEffort } : {}),
      ...(params.contextSize ? { contextSize: params.contextSize } : {}),
      capture: useCapture,
      ...(params.timeout !== undefined ? { timeout: params.timeout } : {}),
    });

    const inputKey = params.kind === "command" ? "args" : "prompt";
    const label = params.kind === "command" ? `sdd ${params.commandName}` : "sdd prompt";

    const execute = async (
      opts: { timeoutMs: number; signal?: AbortSignal; onChunk?: (s: "stdout" | "stderr", t: string) => void },
      markRunning?: () => void,
    ): Promise<Envelope> => {
      return this.mutex.run(params.projectDir, async () => {
        markRunning?.();
        if (opts.signal?.aborted) {
          return {
            ok: false,
            command: label,
            argv: [],
            exitCode: null,
            format: "text",
            durationMs: 0,
            error: { code: "cancelled", message: "Command was cancelled" },
          };
        }
        const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "speckit-rest-sdd-"));
        const wfPath = path.join(tmpDir, "workflow.yml");
        try {
          await fs.writeFile(wfPath, yaml, { mode: 0o600 });
          const argv = [
            "workflow",
            "run",
            `--input=${inputKey}=${params.inputValue}`,
            ...(expectJson ? ["--json"] : []),
            "--",
            wfPath,
          ];
          const envVars = childEnv();
          if (params.feature) {
            envVars.SPECIFY_FEATURE = params.feature;
            envVars.SPECIFY_FEATURE_DIRECTORY = `specs/${params.feature}`;
          }
          const r = await runProcess({
            bin: this.config.specifyBin,
            args: argv,
            cwd: params.projectDir,
            timeoutMs: opts.timeoutMs,
            maxOutputBytes: this.config.maxOutputBytes,
            env: envVars,
            ...(opts.signal ? { signal: opts.signal } : {}),
            ...(opts.onChunk ? { onChunk: opts.onChunk } : {}),
          });
          const env = toEnvelope(label, argv, expectJson, r);
          params.onComplete?.(env);
          return env;
        } finally {
          await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
        }
      });
    };

    return { label, execute };
  }

  async handleDispatch(
    kind: "command" | "prompt",
    commandName: string | undefined,
    projectId: string,
    rawBody: unknown,
    opts: { defaultArgsPrefix?: string } = {},
  ) {
    const projectDir = await this.projects.resolve(projectId);
    await requireInitialized(projectDir);
    const sandboxSettings = resolveProjectSettings(this.projects.getSettings(projectId)).sandbox;
    if (sandboxSettings.isJobsSandboxed) {
      this.telemetry.setMeta({ sandboxed: true });
      throw new ApiError(
        409,
        "sandbox_unavailable",
        "Sandboxed SDD workflow jobs are not supported because the 'shell' sandbox kit does not include `specify`; disable 'Sandbox jobs' for this project or use a sandboxed agent session.",
      );
    }
    this.telemetry.setMeta({ sandboxed: false });

    const body = requireBodyObj(rawBody);
    rejectUnknownKeys(body, DISPATCH_KEYS);

    let inputValue: string;
    if (kind === "command") {
      if (!commandName || !COMMAND_NAME_RE.test(commandName)) {
        throw badRequest(`Invalid Spec Kit command "${commandName ?? ""}" (expected speckit.<name> or speckit.<ext>.<name>)`);
      }
      if (body["prompt"] !== undefined) throw badRequest(`Use "args" (not "prompt") for slash commands`);
      const rawArgs = optionalString(body, "args") ?? "";
      inputValue = opts.defaultArgsPrefix
        ? rawArgs
          ? `${opts.defaultArgsPrefix} ${rawArgs}`
          : opts.defaultArgsPrefix
        : rawArgs;
    } else {
      if (body["args"] !== undefined) throw badRequest(`Use "prompt" (not "args") for ad-hoc prompts`);
      inputValue = requireString(body, "prompt");
      if (!inputValue.trim()) throw badRequest(`"prompt" must not be empty`);
    }

    const feature = optionalString(body, "feature", 128);
    if (feature !== undefined) {
      await resolveFeatureDir(projectDir, feature);
    }

    const integration = optionalId(body, "integration") ?? "auto";
    const model = optionalId(body, "model");
    const reasoningEffort = optionalId(body, "reasoning_effort");
    const contextSize = optionalId(body, "context_size");
    const stream = body["stream"] !== undefined && toBool("stream", body["stream"]);
    const capture = body["capture"] === undefined ? !stream : toBool("capture", body["capture"]);
    const timeout = optionalInt(body, "timeout", 5, 3600);
    const sync = body["sync"] !== undefined && toBool("sync", body["sync"]);

    const { label, execute } = this.buildDispatcher({
      kind,
      ...(commandName ? { commandName } : {}),
      projectDir,
      inputValue,
      ...(feature ? { feature } : {}),
      integration,
      ...(model ? { model } : {}),
      ...(reasoningEffort ? { reasoningEffort } : {}),
      ...(contextSize ? { contextSize } : {}),
      stream,
      capture,
      ...(timeout !== undefined ? { timeout } : {}),
    });

    if (!sync) {
      const view = this.jobs.create({ command: label, project: projectId }, (ctl) =>
        execute({ timeoutMs: this.config.jobTimeoutMs, signal: ctl.signal, onChunk: ctl.log }, ctl.markRunning),
      );
      return httpResponse(
        { ok: true, job: view, links: { self: `/v1/jobs/${view.id}`, events: `/v1/jobs/${view.id}/events` } },
        202,
        { Location: `/v1/jobs/${view.id}` },
      );
    }

    const env = await execute({ timeoutMs: this.config.jobTimeoutMs });
    return httpResponse(env, statusFor(env));
  }

  dispatchCommand(
    commandName: string,
    projectId: string,
    rawBody: unknown,
    opts?: { defaultArgsPrefix?: string },
  ) {
    return this.handleDispatch("command", commandName, projectId, rawBody, opts);
  }
}
