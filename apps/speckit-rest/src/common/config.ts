import os from "node:os";
import path from "node:path";
import { registerAs } from "@nestjs/config";
import { z } from "zod";

export interface Config {
  host: string;
  port: number;
  /** Single API key from the environment (`SPECKIT_REST_API_KEY`). */
  apiKey?: string;
  /** Comma-separated API keys from the environment (`<key>` or `<name>:<key>`). */
  apiKeys?: string;
  /** Local API key file path (plain key or JSON array; auto-created mode 0600 when env keys are unset). */
  apiKeyFile: string;
  /** Optional directory for persisting jobs and SDD sessions across restarts. */
  stateDir?: string;
  /** Optional directory for managed Project Group root folders (defaults to `<stateDir>/groups`). */
  groupsDir?: string;
  /** Optional JSONL telemetry log path. */
  telemetryLog?: string;
  /** Max requests per minute per token (0 = disabled). */
  rateLimit: number;
  /** Absolute, de-duplicated project roots. Everything the API touches lives under these. */
  roots: string[];
  readonly: boolean;
  /** Allow `--trust-*` style options (they let the CLI run unvetted remote code). */
  allowTrust: boolean;
  specifyBin: string;
  /** Minimum supported specify CLI version (SemVer major.minor.patch). */
  minSpecifyVersion: string;
  /** Skip checking `specify version --json` at server startup. */
  skipVersionCheck: boolean;
  /** Timeout for synchronous commands. */
  timeoutMs: number;
  /** Timeout for async (job) commands. */
  jobTimeoutMs: number;
  /** Max bytes captured per stream. */
  maxOutputBytes: number;
  /** Extra browser origins allowed to call the API (default none). */
  allowedOrigins: string[];
  maxJobs: number;
  /** Local Kokoro-82M ONNX model directory (user-provisioned; Studio never downloads models). */
  kokoroModelDir: string;
}

export const APP_CONFIG_NAMESPACE = "app";

const TRUTHY_RE = /^(1|true|yes|on)$/i;

const envBool = () =>
  z
    .string()
    .optional()
    .transform((v) => v !== undefined && TRUTHY_RE.test(v.trim()));

const envNonNegInt = (name: string, def: number, max?: number) =>
  z
    .string()
    .optional()
    .transform((v, ctx) => {
      if (v === undefined || v === "") return def;
      const n = Number(v);
      if (!Number.isInteger(n) || n < 0 || (max !== undefined && n > max)) {
        ctx.addIssue({
          code: "custom",
          message:
            max !== undefined
              ? `${name} must be an integer between 0 and ${max}`
              : `${name} must be a non-negative integer`,
        });
        return z.NEVER;
      }
      return n;
    });

const optNonEmptyStr = () =>
  z
    .string()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined));

/**
 * Zod v4 Standard Schema for `speckit-rest` environment variables.
 * Compatible directly with `@nestjs/config` v12 `ConfigModule.forRoot({ validationSchema })`.
 */
export const envSchema = z.object({
  XDG_STATE_HOME: optNonEmptyStr(),
  SPECKIT_REST_HOST: z
    .string()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : "127.0.0.1")),
  SPECKIT_REST_PORT: envNonNegInt("SPECKIT_REST_PORT", 8765, 65535),
  SPECKIT_REST_API_KEY: optNonEmptyStr(),
  SPECKIT_REST_API_KEYS: optNonEmptyStr(),
  SPECKIT_REST_API_KEY_FILE: optNonEmptyStr(),
  SPECKIT_REST_STATE_DIR: optNonEmptyStr(),
  SPECKIT_REST_GROUPS_DIR: optNonEmptyStr(),
  SPECKIT_REST_TELEMETRY_LOG: optNonEmptyStr(),
  SPECKIT_REST_RATE_LIMIT: envNonNegInt("SPECKIT_REST_RATE_LIMIT", 0),
  SPECKIT_REST_ROOTS: optNonEmptyStr(),
  SPECKIT_REST_READONLY: envBool(),
  SPECKIT_REST_ALLOW_TRUST: envBool(),
  SPECIFY_BIN: z
    .string()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : "specify")),
  SPECKIT_REST_MIN_VERSION: z
    .string()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : "1.0.0")),
  SPECKIT_REST_SKIP_VERSION_CHECK: envBool(),
  SPECKIT_REST_TIMEOUT_MS: envNonNegInt("SPECKIT_REST_TIMEOUT_MS", 120_000),
  SPECKIT_REST_JOB_TIMEOUT_MS: envNonNegInt("SPECKIT_REST_JOB_TIMEOUT_MS", 30 * 60_000),
  SPECKIT_REST_MAX_OUTPUT: envNonNegInt("SPECKIT_REST_MAX_OUTPUT", 4 * 1024 * 1024),
  SPECKIT_REST_ALLOWED_ORIGINS: z
    .string()
    .optional()
    .transform((v) =>
      (v ?? "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  SPECKIT_REST_MAX_JOBS: envNonNegInt("SPECKIT_REST_MAX_JOBS", 200),
  SPECKIT_REST_KOKORO_MODEL_DIR: optNonEmptyStr(),
});

export function defaultStateBaseDir(env: NodeJS.ProcessEnv = process.env): string {
  return path.join(env.XDG_STATE_HOME || path.join(os.homedir(), ".local", "state"), "speckit-rest");
}

export function defaultKokoroModelDir(env: NodeJS.ProcessEnv = process.env): string {
  return path.join(
    env.XDG_CACHE_HOME || path.join(os.homedir(), ".cache"),
    "speckit-studio",
    "kokoro",
    "onnx-community",
    "Kokoro-82M-v1.0-ONNX",
  );
}

export function loadConfig(
  env: NodeJS.ProcessEnv = process.env,
  overrides: Partial<Config> = {},
): Config {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    throw new Error(first?.message ?? "Invalid environment configuration");
  }
  const v = parsed.data;
  const defaultStateBase = defaultStateBaseDir(env);
  const rootsRaw = v.SPECKIT_REST_ROOTS
    ? v.SPECKIT_REST_ROOTS.split(path.delimiter).filter(Boolean)
    : [];
  const roots = [...new Set(rootsRaw.map((r) => path.resolve(r)))];

  const cfg: Config = {
    host: v.SPECKIT_REST_HOST,
    port: v.SPECKIT_REST_PORT,
    apiKey: v.SPECKIT_REST_API_KEY,
    apiKeys: v.SPECKIT_REST_API_KEYS,
    apiKeyFile: v.SPECKIT_REST_API_KEY_FILE ?? path.join(defaultStateBase, "api-key"),
    stateDir: v.SPECKIT_REST_STATE_DIR,
    groupsDir: v.SPECKIT_REST_GROUPS_DIR,
    telemetryLog: v.SPECKIT_REST_TELEMETRY_LOG,
    rateLimit: v.SPECKIT_REST_RATE_LIMIT,
    roots,
    readonly: v.SPECKIT_REST_READONLY,
    allowTrust: v.SPECKIT_REST_ALLOW_TRUST,
    specifyBin: v.SPECIFY_BIN,
    minSpecifyVersion: v.SPECKIT_REST_MIN_VERSION,
    skipVersionCheck: v.SPECKIT_REST_SKIP_VERSION_CHECK,
    timeoutMs: v.SPECKIT_REST_TIMEOUT_MS,
    jobTimeoutMs: v.SPECKIT_REST_JOB_TIMEOUT_MS,
    maxOutputBytes: v.SPECKIT_REST_MAX_OUTPUT,
    allowedOrigins: v.SPECKIT_REST_ALLOWED_ORIGINS,
    maxJobs: v.SPECKIT_REST_MAX_JOBS,
    kokoroModelDir: v.SPECKIT_REST_KOKORO_MODEL_DIR
      ? path.resolve(v.SPECKIT_REST_KOKORO_MODEL_DIR)
      : defaultKokoroModelDir(env),
    ...overrides,
  };

  return cfg;
}

/** Standard `@nestjs/config` typed namespace loaded from `process.env`. */
export const appConfig = registerAs(APP_CONFIG_NAMESPACE, (): Config => loadConfig(process.env));

/** DI injection token for the registered `@nestjs/config` `app` namespace. */
export const APP_CONFIG_KEY = appConfig.KEY;

/** Wraps a programmatic `Config` object as a `@nestjs/config` namespace factory (for tests / `buildApp`). */
export function createStaticAppConfig(config: Config) {
  return registerAs(APP_CONFIG_NAMESPACE, (): Config => config);
}
