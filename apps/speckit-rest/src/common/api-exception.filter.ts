import {
  Catch,
  HttpException,
  Inject,
  Logger,
  NotFoundException,
  Optional,
  type ArgumentsHost,
  type ExceptionFilter,
} from "@nestjs/common";
import { AuthenticationError } from "@nestjs/authentication";
import { HttpAdapterHost } from "@nestjs/core";
import { RequestSecurityService } from "../modules/auth/request-security.service.js";
import { formatErrorResponse } from "./errors.js";

const PRE_GUARD_BODY_PARSE_STATUSES = new Set([400, 413, 415]);

function isPreGuardRouteOrParseError(exception: unknown): boolean {
  if (
    exception instanceof NotFoundException &&
    typeof exception.message === "string" &&
    exception.message.startsWith("Cannot ")
  ) {
    return true;
  }
  if (
    exception instanceof HttpException &&
    exception.cause !== undefined &&
    !(exception.cause instanceof AuthenticationError) &&
    PRE_GUARD_BODY_PARSE_STATUSES.has(exception.getStatus())
  ) {
    return true;
  }
  if (
    !(exception instanceof HttpException) &&
    !(exception instanceof AuthenticationError) &&
    exception !== null &&
    typeof exception === "object" &&
    "statusCode" in exception &&
    typeof (exception as { statusCode: unknown }).statusCode === "number" &&
    PRE_GUARD_BODY_PARSE_STATUSES.has((exception as { statusCode: number }).statusCode)
  ) {
    return true;
  }
  return false;
}

/**
 * Global adapter-agnostic NestJS exception filter enforcing the structured API error envelope
 * and pre-guard API-key authentication/rate-limit gating on unmatched routes and body-parse errors.
 */
@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(ApiExceptionFilter.name);

  constructor(
    @Inject(HttpAdapterHost) private readonly adapterHost: HttpAdapterHost,
    @Optional() @Inject(RequestSecurityService) private readonly requestSecurity?: RequestSecurityService,
  ) {}

  async catch(exception: unknown, host: ArgumentsHost): Promise<void> {
    const http = host.switchToHttp();
    const request = http.getRequest<{ user?: unknown } | undefined>();
    const response = http.getResponse();

    if (this.requestSecurity && request && request.user === undefined && isPreGuardRouteOrParseError(exception)) {
      try {
        await this.requestSecurity.enforce(request, response);
      } catch (securityErr) {
        const secFormatted = formatErrorResponse(securityErr);
        if (secFormatted.shouldLog) {
          this.logger.error(securityErr);
        }
        this.adapterHost.httpAdapter.reply(response, secFormatted.body, secFormatted.status);
        return;
      }
    }

    const formatted = formatErrorResponse(exception);
    if (formatted.shouldLog) {
      this.logger.error(exception);
    }
    this.adapterHost.httpAdapter.reply(response, formatted.body, formatted.status);
  }
}
