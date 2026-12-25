import {
  CONTROL_CHARS_RE,
  SANDBOX_IDENT_RE as IDENT_RE,
  SANDBOX_NAME_RE,
} from "@speckit-studio/contracts/sandbox";
import { SandboxCloneError, SandboxPreflightError, SbxCliError } from "@speckit-studio/sandbox-sdk";

export class SandboxHttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
  }
}

export function requireSandboxName(raw: unknown, label = "name"): string {
  if (typeof raw !== "string" || !SANDBOX_NAME_RE.test(raw)) {
    throw new SandboxHttpError(400, "invalid_input", `${label} must match ${SANDBOX_NAME_RE.source}`);
  }
  return raw;
}

export function requireIdentifier(raw: unknown, label: string): string {
  if (typeof raw !== "string" || !IDENT_RE.test(raw)) {
    throw new SandboxHttpError(400, "invalid_input", `${label} is invalid`);
  }
  return raw;
}

export function requireSingleLine(raw: unknown, label: string, maxLen = 512): string {
  if (typeof raw !== "string" || raw.trim().length === 0 || raw.length > maxLen || CONTROL_CHARS_RE.test(raw)) {
    throw new SandboxHttpError(400, "invalid_input", `${label} must be a non-empty single-line string`);
  }
  return raw;
}

export function requireStringArray(
  raw: unknown,
  label: string,
  opts: { min?: number; max?: number; maxItemLen?: number } = {},
): string[] {
  const { min = 0, max = 64, maxItemLen = 1024 } = opts;
  if (!Array.isArray(raw) || raw.length < min || raw.length > max) {
    throw new SandboxHttpError(400, "invalid_input", `${label} must be an array of ${min}-${max} strings`);
  }
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string" || item.length === 0 || item.length > maxItemLen || CONTROL_CHARS_RE.test(item)) {
      throw new SandboxHttpError(400, "invalid_input", `${label} contains an invalid entry`);
    }
    out.push(item);
  }
  return out;
}

export function optionalEnvMap(raw: unknown): Record<string, string> | undefined {
  if (raw === undefined) return undefined;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new SandboxHttpError(400, "invalid_input", "env must be an object mapping string keys to string values");
  }
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(k) || typeof v !== "string" || v.includes("\0") || v.length > 8_192) {
      throw new SandboxHttpError(400, "invalid_input", `Invalid env entry "${k}"`);
    }
    out[k] = v;
  }
  return out;
}

export function mapSbxError(err: unknown): SandboxHttpError {
  if (err instanceof SandboxHttpError) return err;
  if (err instanceof SandboxCloneError) {
    const status =
      err.code === "invalid_branch_name"
        ? 400
        : err.code === "branch_exists" || err.code === "remote_missing" || err.code === "nothing_to_commit"
          ? 409
          : 502;
    return new SandboxHttpError(status, err.code, err.message, err.details);
  }
  if (err instanceof SandboxPreflightError) {
    return new SandboxHttpError(409, err.code, err.message, err.hint ? { hint: err.hint } : undefined);
  }
  if (err instanceof SbxCliError) {
    const status =
      err.code === "sandbox_unavailable" ||
      err.code === "sandbox_not_signed_in" ||
      err.code === "sandbox_policy_uninitialized"
        ? 409
        : 502;
    return new SandboxHttpError(status, err.code, err.message, {
      ...(err.stderrTail ? { stderrTail: err.stderrTail } : {}),
      ...(err.exitCode !== null ? { exitCode: err.exitCode } : {}),
    });
  }
  return new SandboxHttpError(502, "sbx_failed", err instanceof Error ? err.message : String(err));
}
