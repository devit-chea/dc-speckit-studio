import type { SbxErrorCode } from "./types.js";

const STDERR_CAP = 2_000;
const ENV_PAIR_RE = /\b([A-Z][A-Z0-9_]{1,63})=([^\s"'`,;]+)/g;

/** Strip env-looking KEY=value secrets and keep at most 2,000 trailing chars. */
export function redactStderr(raw: string): string {
  const masked = raw.replace(ENV_PAIR_RE, "$1=[REDACTED]");
  return masked.length > STDERR_CAP ? masked.slice(-STDERR_CAP) : masked;
}

export class SbxCliError extends Error {
  constructor(
    readonly code: SbxErrorCode,
    message: string,
    readonly exitCode: number | null,
    readonly stderrTail: string,
  ) {
    super(message);
    this.name = "SbxCliError";
  }
}

export { SbxCliError as SbxError };

export function classifyFailure(
  err: NodeJS.ErrnoException | null,
  stderr: string,
  exitCode: number | null,
): SbxErrorCode {
  if (err?.code === "ENOENT") return "sandbox_unavailable";
  if (/invalid_grant|not signed in|login required|sbx login|docker login/i.test(stderr)) {
    return "sandbox_not_signed_in";
  }
  if (/policy not initialized|sbx policy init/i.test(stderr)) {
    return "sandbox_policy_uninitialized";
  }
  if (exitCode === 125) return "sandbox_start_failed";
  return "sbx_failed";
}
