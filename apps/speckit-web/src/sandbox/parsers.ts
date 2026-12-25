const SANDBOX_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const ENV_KEY_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

export function validateSandboxName(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return "Sandbox name is required.";
  if (!SANDBOX_NAME_RE.test(trimmed)) {
    return "Must start with a letter or digit and contain only letters, digits, '.', '_', or '-'.";
  }
  return null;
}

/** Splits a newline-delimited list into trimmed, unique, non-empty lines. */
export function parseLineList(raw: string): string[] {
  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  return [...new Set(lines)];
}

/** Parses KEY=VALUE lines into an env map; blank lines and `#` comments are ignored. */
export function parseEnvLines(raw: string): { env: Record<string, string>; error: string | null } {
  const env: Record<string, string> = {};
  const lines = raw.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const line = (lines[i] ?? "").trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) {
      return { env: {}, error: `Line ${i + 1}: expected KEY=VALUE format.` };
    }
    const key = line.slice(0, eq).trim();
    const value = line.slice(eq + 1);
    if (!ENV_KEY_RE.test(key)) {
      return { env: {}, error: `Line ${i + 1}: invalid environment variable name "${key}".` };
    }
    env[key] = value;
  }
  return { env, error: null };
}

/**
 * Tokenizes a command string into argv tokens with support for single quotes,
 * double quotes, and backslash escapes outside single quotes.
 */
export function parseCommandLine(raw: string): { argv: string[]; error: string | null } {
  const argv: string[] = [];
  let current = "";
  let inSingle = false;
  let inDouble = false;
  let hasToken = false;

  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (ch === undefined) break;
    if (inSingle) {
      if (ch === "'") {
        inSingle = false;
      } else {
        current += ch;
      }
      continue;
    }
    if (inDouble) {
      if (ch === '"') {
        inDouble = false;
      } else if (ch === "\\" && i + 1 < raw.length) {
        i += 1;
        current += raw[i];
      } else {
        current += ch;
      }
      continue;
    }
    if (/\s/.test(ch)) {
      if (hasToken) {
        argv.push(current);
        current = "";
        hasToken = false;
      }
      continue;
    }
    if (ch === "'") {
      inSingle = true;
      hasToken = true;
    } else if (ch === '"') {
      inDouble = true;
      hasToken = true;
    } else if (ch === "\\" && i + 1 < raw.length) {
      i += 1;
      current += raw[i];
      hasToken = true;
    } else {
      current += ch;
      hasToken = true;
    }
  }

  if (inSingle || inDouble) {
    return { argv: [], error: "Unclosed quote in command." };
  }
  if (hasToken) {
    argv.push(current);
  }
  return { argv, error: null };
}
