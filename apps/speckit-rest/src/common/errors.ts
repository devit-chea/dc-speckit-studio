import { HttpException } from "@nestjs/common";
import { AuthenticationError } from "@nestjs/authentication";
import { SpecifyCliError } from "@speckit-studio/specify-cli";

/** An error that maps directly onto an HTTP response. */
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export const badRequest = (message: string, details?: unknown) =>
  new ApiError(400, "invalid_request", message, details);
export const forbidden = (code: string, message: string) => new ApiError(403, code, message);
export const notFound = (message: string) => new ApiError(404, "not_found", message);

export interface FormattedError {
  status: number;
  body: { ok: false; error: { code: string; message: string; details?: unknown } };
  shouldLog: boolean;
}

const UNAUTHORIZED_ERROR: FormattedError = {
  status: 401,
  body: { ok: false, error: { code: "unauthorized", message: "Missing or invalid API key" } },
  shouldLog: false,
};

/**
 * Pure formatter converting ApiError, SpecifyCliError, AuthenticationError, NestJS HttpException,
 * adapter 4xx errors, or unknown exceptions into the canonical `{ ok: false, error: { code, message, details? } }` envelope.
 */
export function formatErrorResponse(err: unknown): FormattedError {
  if (err instanceof AuthenticationError) {
    return UNAUTHORIZED_ERROR;
  }

  if (err instanceof ApiError) {
    return {
      status: err.status,
      body: {
        ok: false,
        error: {
          code: err.code,
          message: err.message,
          ...(err.details !== undefined ? { details: err.details } : {}),
        },
      },
      shouldLog: false,
    };
  }

  if (err instanceof SpecifyCliError) {
    return {
      status: err.statusHint,
      body: {
        ok: false,
        error: {
          code: err.code,
          message: err.message,
          ...(err.details !== undefined ? { details: err.details } : {}),
        },
      },
      shouldLog: false,
    };
  }

  if (err instanceof HttpException) {
    const status = err.getStatus();
    const res = err.getResponse();
    const message =
      typeof res === "string"
        ? res
        : typeof res === "object" && res !== null && "message" in res
          ? Array.isArray((res as { message: unknown }).message)
            ? ((res as { message: unknown[] }).message.join("; ") || err.message)
            : String((res as { message: unknown }).message)
          : err.message;
    if (status === 401) {
      return UNAUTHORIZED_ERROR;
    }
    if (status === 404) {
      return {
        status: 404,
        body: { ok: false, error: { code: "not_found", message: "Route not found" } },
        shouldLog: false,
      };
    }
    if (status === 429) {
      return {
        status: 429,
        body: { ok: false, error: { code: "rate_limited", message: "Rate limit exceeded; retry later" } },
        shouldLog: false,
      };
    }
    if (status >= 400 && status < 500) {
      return {
        status,
        body: { ok: false, error: { code: "invalid_request", message } },
        shouldLog: false,
      };
    }
    return {
      status: 500,
      body: { ok: false, error: { code: "internal_error", message: "Internal server error" } },
      shouldLog: true,
    };
  }

  const withStatus = err as { statusCode?: unknown; message?: unknown } | null | undefined;
  if (
    withStatus &&
    typeof withStatus.statusCode === "number" &&
    withStatus.statusCode >= 400 &&
    withStatus.statusCode < 500
  ) {
    return {
      status: withStatus.statusCode,
      body: {
        ok: false,
        error: {
          code: "invalid_request",
          message: typeof withStatus.message === "string" ? withStatus.message : "Invalid request",
        },
      },
      shouldLog: false,
    };
  }

  return {
    status: 500,
    body: { ok: false, error: { code: "internal_error", message: "Internal server error" } },
    shouldLog: true,
  };
}
