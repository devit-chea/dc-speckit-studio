export type SpecifyCliErrorCode =
  | "invalid_request"
  | "path_not_allowed"
  | "trust_disabled"
  | "spawn_failed"
  | "version_unsupported"
  | "mcp_disconnected"
  | "mcp_timeout"
  | "mcp_write_failed";

/**
 * Structured error raised by `@speckit-studio/specify-cli` for validation, security policy,
 * version compatibility, and stdio MCP bridge failures.
 */
export class SpecifyCliError extends Error {
  constructor(
    public readonly code: SpecifyCliErrorCode,
    message: string,
    public readonly statusHint: number = 400,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "SpecifyCliError";
  }
}

export const invalidRequest = (message: string, details?: unknown) =>
  new SpecifyCliError("invalid_request", message, 400, details);

export const policyForbidden = (code: "path_not_allowed" | "trust_disabled", message: string) =>
  new SpecifyCliError(code, message, 403);
