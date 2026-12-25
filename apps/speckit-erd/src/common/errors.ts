import { HttpException } from "@nestjs/common";

export class ApiError extends HttpException {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(
      {
        ok: false,
        error: {
          code,
          message,
          ...(details !== undefined ? { details } : {}),
        },
      },
      statusCode,
    );
    this.name = "ApiError";
  }
}

export const badRequest = (code: string, message: string, details?: unknown) =>
  new ApiError(400, code, message, details);

export const unauthorized = (message = "Missing or invalid API key") =>
  new ApiError(401, "unauthorized", message);

export const forbidden = (code: string, message: string, details?: unknown) =>
  new ApiError(403, code, message, details);

export const notFound = (code: string, message: string, details?: unknown) =>
  new ApiError(404, code, message, details);

export const conflict = (code: string, message: string, details?: unknown) =>
  new ApiError(409, code, message, details);

export function formatErrorResponse(exception: unknown): {
  status: number;
  body: { ok: false; error: { code: string; message: string; details?: unknown } };
  shouldLog: boolean;
} {
  if (exception instanceof ApiError) {
    return {
      status: exception.statusCode,
      body: {
        ok: false,
        error: {
          code: exception.code,
          message: exception.message,
          ...(exception.details !== undefined ? { details: exception.details } : {}),
        },
      },
      shouldLog: exception.statusCode >= 500,
    };
  }

  if (exception instanceof HttpException) {
    const status = exception.getStatus();
    const res = exception.getResponse();
    const message =
      typeof res === "string"
        ? res
        : typeof res === "object" && res !== null && "message" in res
          ? String((res as { message: unknown }).message)
          : exception.message;
    const code = status === 404 ? "not_found" : status === 413 ? "payload_too_large" : `http_${status}`;
    return {
      status,
      body: { ok: false, error: { code, message } },
      shouldLog: status >= 500,
    };
  }

  if (
    exception !== null &&
    typeof exception === "object" &&
    "statusCode" in exception &&
    typeof (exception as { statusCode: unknown }).statusCode === "number"
  ) {
    const status = (exception as { statusCode: number }).statusCode;
    const message = exception instanceof Error ? exception.message : "Bad request";
    const code = status === 413 ? "payload_too_large" : status === 415 ? "unsupported_media_type" : "invalid_request";
    return {
      status,
      body: { ok: false, error: { code, message } },
      shouldLog: status >= 500,
    };
  }

  return {
    status: 500,
    body: {
      ok: false,
      error: {
        code: "internal_error",
        message: "Internal server error",
      },
    },
    shouldLog: true,
  };
}
