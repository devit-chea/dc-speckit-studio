import fs from "node:fs/promises";
import path from "node:path";
import { Inject, Injectable } from "@nestjs/common";
import {
  buildInitHereArgs,
  buildIntegrationInstallArgs,
  childEnv,
  defaultScriptForHost,
  runProcess,
  type SpecifyScriptKind,
} from "@speckit-studio/specify-cli";
import { APP_CONFIG_KEY, type Config } from "../../common/config.js";
import { ApiError, badRequest, notFound } from "../../common/errors.js";
import { KeyedMutex } from "../../common/mutex.js";
import type { GroupInfo } from "./group-fs.js";
import { GroupRegistry } from "./group-registry.service.js";

const INTEGRATION_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
const MAX_INTEGRATIONS = 10;
const ALLOWED_SCRIPTS = new Set(["sh", "ps", "py"]);

export interface InitGroupOptions {
  integration?: unknown;
  integrations?: unknown;
  script?: unknown;
}

export interface InitGroupResult {
  group: GroupInfo;
  stdout: string;
  stderr: string;
}

function scrubDiagnostics(text: string): string {
  return text
    .replace(/Bearer\s+[A-Za-z0-9._~+/-]+=*/gi, "Bearer [REDACTED]")
    .replace(/(sk-[A-Za-z0-9_-]{12,}|AIza[A-Za-z0-9_-]{16,})/g, "[REDACTED]")
    .slice(0, 4096);
}

function parseIntegrations(options: InitGroupOptions): string[] {
  const rawList: string[] = [];

  if (options.integration !== undefined && options.integration !== null && options.integration !== "") {
    if (typeof options.integration !== "string") {
      throw badRequest(`"integration" must be a string`);
    }
    for (const part of options.integration.split(",")) {
      const cleaned = part.trim().toLowerCase();
      if (cleaned) rawList.push(cleaned);
    }
  }

  if (options.integrations !== undefined && options.integrations !== null) {
    if (!Array.isArray(options.integrations)) {
      throw badRequest(`"integrations" must be an array of integration keys`);
    }
    for (const item of options.integrations) {
      if (typeof item !== "string") {
        throw badRequest(`Each entry in "integrations" must be a string`);
      }
      for (const part of item.split(",")) {
        const cleaned = part.trim().toLowerCase();
        if (cleaned) rawList.push(cleaned);
      }
    }
  }

  const deduped: string[] = [];
  const seen = new Set<string>();
  for (const key of rawList) {
    if (!INTEGRATION_RE.test(key)) {
      throw badRequest(
        `Invalid integration "${key}": use lowercase keys like claude, agy, opencode, codex, gemini, or copilot`,
      );
    }
    if (!seen.has(key)) {
      seen.add(key);
      deduped.push(key);
    }
  }

  if (deduped.length > MAX_INTEGRATIONS) {
    throw badRequest(`At most ${MAX_INTEGRATIONS} integrations may be installed at once`);
  }
  return deduped;
}

@Injectable()
export class GroupsInitService {
  constructor(
    @Inject(APP_CONFIG_KEY) private readonly config: Config,
    @Inject(GroupRegistry) private readonly groups: GroupRegistry,
    @Inject(KeyedMutex) private readonly mutex: KeyedMutex,
  ) {}

  async initSpecify(groupId: string, options: InitGroupOptions = {}): Promise<InitGroupResult> {
    if (!this.groups.hasGroupId(groupId)) {
      throw notFound(`Unknown group "${groupId}"`);
    }

    const integrations = parseIntegrations(options);
    let script: SpecifyScriptKind = defaultScriptForHost();
    if (options.script !== undefined && options.script !== null && options.script !== "") {
      if (typeof options.script !== "string" || !ALLOWED_SCRIPTS.has(options.script)) {
        throw badRequest(`"script" must be one of "sh", "ps", or "py"`);
      }
      script = options.script as SpecifyScriptKind;
    }

    return this.mutex.run(`group:${groupId}`, async () => {
      const groupPath = this.groups.getGroupPath(groupId);
      if (!groupPath) throw notFound(`Unknown group "${groupId}"`);

      const specifyDir = path.join(groupPath, ".specify");
      try {
        const lst = await fs.lstat(specifyDir);
        if (lst.isDirectory() && !lst.isSymbolicLink()) {
          throw new ApiError(409, "already_initialized", `Group "${groupId}" already has a .specify directory`);
        }
        throw new ApiError(409, "already_initialized", `Group "${groupId}" already has an entry at .specify`);
      } catch (err) {
        if (err instanceof ApiError) throw err;
        if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
      }

      const [primaryIntegration, ...extraIntegrations] = integrations;
      const initArgs = buildInitHereArgs({
        script,
        ...(primaryIntegration ? { integration: primaryIntegration } : {}),
      });

      const res = await runProcess({
        bin: this.config.specifyBin,
        args: initArgs,
        cwd: groupPath,
        timeoutMs: this.config.timeoutMs,
        maxOutputBytes: this.config.maxOutputBytes,
        env: childEnv(),
      });

      if (res.spawnError) {
        throw new ApiError(
          503,
          "specify_unavailable",
          `Could not run "${this.config.specifyBin}": ${res.spawnError}. Ensure the Spec Kit CLI is installed and on PATH.`,
        );
      }
      if (res.timedOut) {
        throw new ApiError(
          504,
          "init_timeout",
          `Initializing .specify in group "${groupId}" timed out after ${this.config.timeoutMs}ms`,
        );
      }
      if (res.exitCode !== 0) {
        const detail = scrubDiagnostics((res.stderr || res.stdout).trim());
        throw new ApiError(
          502,
          "init_failed",
          `Spec Kit initialization failed in group "${groupId}" (exit ${res.exitCode})${detail ? `: ${detail}` : ""}`,
        );
      }

      const stdoutParts = [res.stdout];
      const stderrParts = [res.stderr];

      for (const extra of extraIntegrations) {
        const installRes = await runProcess({
          bin: this.config.specifyBin,
          args: buildIntegrationInstallArgs(extra, { script }),
          cwd: groupPath,
          timeoutMs: this.config.timeoutMs,
          maxOutputBytes: this.config.maxOutputBytes,
          env: childEnv(),
        });
        if (installRes.timedOut) {
          throw new ApiError(
            504,
            "init_timeout",
            `Installing integration "${extra}" in group "${groupId}" timed out after ${this.config.timeoutMs}ms`,
          );
        }
        if (installRes.exitCode !== 0) {
          const detail = scrubDiagnostics((installRes.stderr || installRes.stdout).trim());
          throw new ApiError(
            502,
            "init_failed",
            `Group initialized with "${primaryIntegration}", but installing "${extra}" failed (exit ${installRes.exitCode})${detail ? `: ${detail}` : ""}`,
          );
        }
        if (installRes.stdout) stdoutParts.push(installRes.stdout);
        if (installRes.stderr) stderrParts.push(installRes.stderr);
      }

      await this.groups.syncSkillAfterInit(groupId);
      const group = await this.groups.get(groupId);
      return {
        group,
        stdout: scrubDiagnostics(stdoutParts.join("\n")),
        stderr: scrubDiagnostics(stderrParts.join("\n")),
      };
    });
  }
}
