import { SpecifyCliError } from "./errors.js";
import { childEnv, runProcess } from "./runner.js";

export function parseSemver(v: string): [number, number, number] | null {
  const m = /(\d+)\.(\d+)\.(\d+)/.exec(v);
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

export function isVersionAtLeast(actual: string, minimum: string): boolean {
  const a = parseSemver(actual);
  const b = parseSemver(minimum);
  if (!a || !b) return false;
  if (a[0] !== b[0]) return a[0] > b[0];
  if (a[1] !== b[1]) return a[1] > b[1];
  return a[2] >= b[2];
}

export async function checkSpecifyVersion(bin: string, minVersion: string, cwd: string): Promise<string> {
  const r = await runProcess({
    bin,
    args: ["version", "--json"],
    cwd,
    timeoutMs: 15_000,
    maxOutputBytes: 256 * 1024,
    env: childEnv(),
  });
  if (r.spawnError) {
    throw new SpecifyCliError(
      "spawn_failed",
      `Could not execute "${bin}": ${r.spawnError}. Set SPECIFY_BIN (or SPECKIT_REST_SKIP_VERSION_CHECK=1).`,
      502,
    );
  }
  if (r.exitCode !== 0) {
    throw new SpecifyCliError(
      "version_unsupported",
      `"${bin} version --json" failed (exit ${r.exitCode}): ${(r.stderr || r.stdout).trim()}`,
      502,
    );
  }
  let cliVersion: string | undefined;
  try {
    const parsed = JSON.parse(r.stdout) as { cli_version?: unknown };
    if (typeof parsed.cli_version === "string") cliVersion = parsed.cli_version;
  } catch {
    /* handled below */
  }
  if (!cliVersion) {
    throw new SpecifyCliError(
      "version_unsupported",
      `"${bin} version --json" did not return a valid cli_version field`,
      502,
    );
  }
  if (!isVersionAtLeast(cliVersion, minVersion)) {
    throw new SpecifyCliError(
      "version_unsupported",
      `Unsupported specify CLI version ${cliVersion} (minimum required: ${minVersion}). Upgrade specify or set SPECKIT_REST_SKIP_VERSION_CHECK=1.`,
      502,
    );
  }
  return cliVersion;
}
