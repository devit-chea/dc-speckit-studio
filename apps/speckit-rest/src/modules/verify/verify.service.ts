import fs from "node:fs/promises";
import path from "node:path";
import { Inject, Injectable, Optional } from "@nestjs/common";
import { SbxCli } from "@speckit-studio/sandbox-sdk";
import { APP_CONFIG_KEY, type Config } from "../../common/config.js";
import { badRequest, notFound } from "../../common/errors.js";
import { httpResponse } from "../../common/http-response.js";
import { KeyedMutex } from "../../common/mutex.js";
import {
  childEnv,
  runProcess,
  statusFor,
  toBool,
  toEnvelope,
  type Envelope,
} from "@speckit-studio/specify-cli";
import { SBX_CLI } from "../../common/tokens.js";
import { JobStore } from "../jobs/job-store.service.js";
import { ProjectRegistry } from "../projects/project-registry.service.js";
import { resolveProjectSettings } from "../projects/project-settings.helpers.js";
import { TelemetryService } from "../telemetry/telemetry.service.js";
import { jobSandboxName, preflightJobSandbox, runInSandbox } from "./sandbox-executor.js";

export interface VerifyTarget {
  name: string;
  bin: string;
  args: string[];
  source: string;
}

async function exists(p: string): Promise<boolean> {
  try {
    await fs.stat(p);
    return true;
  } catch {
    return false;
  }
}

const STANDARD_NPM_SCRIPTS = ["test", "build", "lint", "typecheck", "check"] as const;

/** Auto-detect standard, safe verification targets for a project (no arbitrary shell). */
export async function detectVerifyTargets(projectDir: string): Promise<VerifyTarget[]> {
  const targets: VerifyTarget[] = [];
  const added = new Set<string>();
  const add = (t: VerifyTarget) => {
    if (added.has(t.name)) return;
    added.add(t.name);
    targets.push(t);
  };

  const pkgPath = path.join(projectDir, "package.json");
  if (await exists(pkgPath)) {
    try {
      const pkg = JSON.parse(await fs.readFile(pkgPath, "utf8")) as { scripts?: Record<string, unknown> };
      const scripts = pkg.scripts ?? {};
      const pm = (await exists(path.join(projectDir, "pnpm-lock.yaml")))
        ? "pnpm"
        : (await exists(path.join(projectDir, "yarn.lock")))
          ? "yarn"
          : "npm";
      for (const name of STANDARD_NPM_SCRIPTS) {
        if (typeof scripts[name] === "string" && scripts[name].trim()) {
          const args = pm === "npm" ? ["run", name] : [name];
          add({ name, bin: pm, args, source: `package.json (${pm})` });
        }
      }
    } catch {
      /* ignore malformed package.json */
    }
  }

  if ((await exists(path.join(projectDir, "pyproject.toml"))) || (await exists(path.join(projectDir, "pytest.ini")))) {
    add({ name: "pytest", bin: "pytest", args: [], source: "python project" });
    if (!added.has("test")) add({ name: "test", bin: "pytest", args: [], source: "python project" });
  }

  if (await exists(path.join(projectDir, "go.mod"))) {
    add({ name: "go-test", bin: "go", args: ["test", "./..."], source: "go.mod" });
    add({ name: "go-build", bin: "go", args: ["build", "./..."], source: "go.mod" });
    if (!added.has("test")) add({ name: "test", bin: "go", args: ["test", "./..."], source: "go.mod" });
    if (!added.has("build")) add({ name: "build", bin: "go", args: ["build", "./..."], source: "go.mod" });
  }

  if (await exists(path.join(projectDir, "Cargo.toml"))) {
    add({ name: "cargo-test", bin: "cargo", args: ["test"], source: "Cargo.toml" });
    add({ name: "cargo-check", bin: "cargo", args: ["check"], source: "Cargo.toml" });
    if (!added.has("test")) add({ name: "test", bin: "cargo", args: ["test"], source: "Cargo.toml" });
    if (!added.has("build")) add({ name: "build", bin: "cargo", args: ["build"], source: "Cargo.toml" });
  }

  return targets;
}

@Injectable()
export class VerifyService {
  constructor(
    @Inject(APP_CONFIG_KEY) private readonly config: Config,
    @Inject(ProjectRegistry) private readonly projects: ProjectRegistry,
    @Inject(KeyedMutex) private readonly mutex: KeyedMutex,
    @Inject(JobStore) private readonly jobs: JobStore,
    @Inject(TelemetryService) private readonly telemetry: TelemetryService,
    @Optional() @Inject(SBX_CLI) private readonly sbxCliOverride?: SbxCli,
  ) {}

  async listTargets(projectId: string) {
    const projectDir = await this.projects.resolve(projectId);
    const targets = await detectVerifyTargets(projectDir);
    return {
      ok: true,
      targets: targets.map((t) => ({ name: t.name, command: [t.bin, ...t.args].join(" "), source: t.source })),
    };
  }

  async runTarget(projectId: string, targetName: string, rawBody: unknown) {
    const projectDir = await this.projects.resolve(projectId);
    const body = (rawBody ?? {}) as Record<string, unknown>;
    if (typeof body !== "object" || Array.isArray(body)) {
      throw badRequest("Request body must be a JSON object");
    }
    for (const k of Object.keys(body)) {
      if (k !== "sync") throw badRequest(`Unknown parameter "${k}"`, { allowed: ["sync"] });
    }
    const sync = body["sync"] !== undefined && toBool("sync", body["sync"]);

    const targets = await detectVerifyTargets(projectDir);
    const target = targets.find((t) => t.name === targetName);
    if (!target) {
      throw notFound(
        `Unknown verification target "${targetName}" (available: ${targets.map((t) => t.name).join(", ") || "none"})`,
      );
    }

    const label = `verify ${target.name}`;
    const argv = [target.bin, ...target.args];
    const sandboxSettings = resolveProjectSettings(this.projects.getSettings(projectId)).sandbox;
    const isSandboxed = sandboxSettings.isJobsSandboxed;
    const sbxCli = this.sbxCliOverride ?? new SbxCli();
    let sandboxName: string | undefined;
    if (isSandboxed) {
      const preflight = await preflightJobSandbox(sbxCli);
      sandboxName = jobSandboxName();
      this.telemetry.setMeta({
        sandboxed: true,
        sandboxMode: "shared",
        sandboxPolicy: { globalPreset: preflight.globalPreset, denyNetwork: sandboxSettings.denyNetwork },
      });
    } else {
      this.telemetry.setMeta({ sandboxed: false });
    }

    const execute = async (
      opts: { timeoutMs: number; signal?: AbortSignal; onChunk?: (s: "stdout" | "stderr", t: string) => void },
      markRunning?: () => void,
    ): Promise<Envelope> => {
      return this.mutex.run(projectDir, async () => {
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
        const runArgs = {
          bin: target.bin,
          args: target.args,
          cwd: projectDir,
          timeoutMs: opts.timeoutMs,
          maxOutputBytes: this.config.maxOutputBytes,
          env: childEnv(),
          ...(opts.signal ? { signal: opts.signal } : {}),
          ...(opts.onChunk ? { onChunk: opts.onChunk } : {}),
        };
        const r = isSandboxed
          ? await runInSandbox({
              ...runArgs,
              cli: sbxCli,
              sandboxName: sandboxName!,
              projectDir,
              denyNetwork: sandboxSettings.denyNetwork,
            })
          : await runProcess(runArgs);
        return toEnvelope(label, argv, false, r);
      });
    };

    if (!sync) {
      const view = this.jobs.create(
        { command: label, project: projectId, sandboxed: isSandboxed, ...(sandboxName ? { sandboxName } : {}) },
        (ctl) => execute({ timeoutMs: this.config.jobTimeoutMs, signal: ctl.signal, onChunk: ctl.log }, ctl.markRunning),
      );
      return httpResponse(
        { ok: true, job: view, links: { self: `/v1/jobs/${view.id}`, events: `/v1/jobs/${view.id}/events` } },
        202,
        { Location: `/v1/jobs/${view.id}` },
      );
    }

    const env = await execute({ timeoutMs: this.config.timeoutMs });
    return httpResponse(env, statusFor(env));
  }
}
