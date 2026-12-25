const REDACTION = "[REDACTED]";

const SECRET_PATTERNS: readonly RegExp[] = [
  // Authorization Bearer tokens & JWTs
  /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi,
  // Anthropic API & OAuth keys
  /\bsk-ant-[A-Za-z0-9_-]{8,}/g,
  // OpenAI / Spec Kit REST / generic sk- or sk_ keys
  /\bsk[_-][A-Za-z0-9_-]{16,}/g,
  // Google API keys
  /\bAIza[0-9A-Za-z_-]{16,}/g,
  // GitHub tokens
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{16,}/g,
  // HTTP credential headers & cookies
  /\b(?:authorization|x-api-key|cookie|set-cookie)\s*:\s*[^\r\n]+/gi,
  // Env-style or query-style secret values
  /\b((?:token|api[_-]?key|secret|password|access_token|refresh_token)\s*[=:]\s*)([^\s&;"']+)/gi,
];

/** Scrub OAuth tokens, API keys, auth headers, and cookies before logging, persisting, or returning text. */
export function scrubSecrets(input: string): string {
  let result = input;
  for (const pattern of SECRET_PATTERNS) {
    result = result.replace(pattern, (match, prefix?: string) => {
      if (prefix && pattern.source.includes("(")) {
        return `${prefix}${REDACTION}`;
      }
      if (/^(?:authorization|x-api-key|cookie|set-cookie)\s*:/i.test(match)) {
        const colonIdx = match.indexOf(":");
        return `${match.slice(0, colonIdx + 1)} ${REDACTION}`;
      }
      if (/^bearer\s+/i.test(match)) {
        return `Bearer ${REDACTION}`;
      }
      return REDACTION;
    });
  }
  return result;
}
