import { Inject, Injectable } from "@nestjs/common";
import {
  buildArgs,
  childEnv,
  runProcess,
  statusFor,
  toBool,
  toEnvelope,
  type CommandSpec,
  type Envelope,
} from "@speckit-studio/specify-cli";
import { APP_CONFIG_KEY, type Config } from "../../common/config.js";
import { ApiError, badRequest } from "../../common/errors.js";
import { httpResponse, type HttpResponse } from "../../common/http-response.js";
import { KeyedMutex } from "../../common/mutex.js";
import type { ApiKeyIdentity } from "../../common/types.js";
import { JobStore } from "../jobs/job-store.service.js";
import { ProjectRegistry } from "../projects/project-registry.service.js";
import { TelemetryService } from "../telemetry/telemetry.service.js";

type Input = Record<string, unknown>;

export interface CommandRequestInput {
  actor: ApiKeyIdentity;
  params: Record<string, string>;
  query: Record<string, unknown>;
  body: unknown;
}

function requiresConfirm(spec: CommandSpec, input: Input): boolean {
  const truthy = (k: string) => input[k] !== undefined && toBool(k, input[k]);
  if (spec.confirmWhen) return truthy(spec.confirmWhen);
  if (spec.confirm) return !(spec.confirmUnless && truthy(spec.confirmUnless));
  return false;
}

@Injectable()
export class CommandExecutorService {
  constructor(
    @Inject(APP_CONFIG_KEY) private readonly config: Config,
    @Inject(ProjectRegistry) private readonly projects: ProjectRegistry,
    @Inject(KeyedMutex) private readonly mutex: KeyedMutex,
    @Inject(JobStore) private readonly jobs: JobStore,
    @Inject(TelemetryService) private readonly telemetry: TelemetryService,
  ) {}

  async execute(spec: CommandSpec, reqInput: CommandRequestInput): Promise<HttpResponse<unknown>> {
    const params = { ...reqInput.params };
    const projectId = params["projectId"];
    delete params["projectId"];
    if (projectId) {
      this.telemetry.setMeta({ project: projectId });
    }

    const queryish = spec.method === "GET" || spec.method === "DELETE";
    const source = queryish ? reqInput.query : reqInput.body;
    if (source !== undefined && source !== null && (typeof source !== "object" || Array.isArray(source))) {
      throw badRequest("Request body must be a JSON object");
    }
    const input: Input = { ...((source as Input | undefined) ?? {}), ...params };
    if (!queryish && reqInput.query && reqInput.query["async"] !== undefined) {
      input["async"] = reqInput.query["async"];
    }

    if (spec.risk !== "read" && this.config.readonly) {
      throw new ApiError(403, "read_only_mode", "Server is running in read-only mode");
    }
    if (requiresConfirm(spec, input) && !(input["confirm"] !== undefined && toBool("confirm", input["confirm"]))) {
      throw new ApiError(428, "confirmation_required", `This operation requires "confirm": true`, {
        command: spec.id,
        risk: spec.risk,
      });
    }
    const wantAsync = input["async"] !== undefined && toBool("async", input["async"]);

    let cwd: string;
    let lockKey: string | undefined;
    if (spec.scope === "project") {
      cwd = await this.projects.resolve(projectId ?? "");
      lockKey = cwd;
    } else {
      cwd = this.config.roots[0] ?? process.cwd();
      lockKey = spec.id === "self.upgrade" ? "__self__" : undefined;
    }
    if (spec.risk === "read") lockKey = undefined;

    const argv = await buildArgs(spec, input, {
      isPathAllowed: (absPath) => this.projects.isInsideRoots(absPath),
      baseDir: cwd,
      allowTrust: this.config.allowTrust,
    });

    const label = spec.cli.join(" ");
    const run = async (
      opts: { timeoutMs: number; signal?: AbortSignal; onChunk?: (s: "stdout" | "stderr", t: string) => void },
      markRunning?: () => void,
    ): Promise<Envelope> => {
      const body = async (): Promise<Envelope> => {
        markRunning?.();
        if (opts.signal?.aborted) {
          return {
            ok: false,
            command: label,
            argv,
            exitCode: null,
            format: "text",
            durationMs: 0,
            error: { code: "cancelled", message: "Command was cancelled" },
          };
        }
        const r = await runProcess({
          bin: this.config.specifyBin,
          args: argv,
          cwd,
          timeoutMs: opts.timeoutMs,
          maxOutputBytes: this.config.maxOutputBytes,
          env: childEnv(),
          ...(opts.signal ? { signal: opts.signal } : {}),
          ...(opts.onChunk ? { onChunk: opts.onChunk } : {}),
        });
        return toEnvelope(label, argv, spec.json, r);
      };
      return lockKey ? this.mutex.run(lockKey, body) : body();
    };

    if (spec.long || wantAsync) {
      this.telemetry.setMeta({ sandboxed: false });
      const view = this.jobs.create(
        { command: label, ...(projectId ? { project: projectId } : {}), sandboxed: false },
        (ctl) => run({ timeoutMs: this.config.jobTimeoutMs, signal: ctl.signal, onChunk: ctl.log }, ctl.markRunning),
      );
      return httpResponse(
        { ok: true, job: view, links: { self: `/v1/jobs/${view.id}`, events: `/v1/jobs/${view.id}/events` } },
        202,
        { Location: `/v1/jobs/${view.id}` },
      );
    }

    const env = await run({ timeoutMs: this.config.timeoutMs });
    return httpResponse(env, statusFor(env));
  }
}
