import { Catch, Inject, Logger, type ArgumentsHost, type ExceptionFilter } from "@nestjs/common";
import { HttpAdapterHost } from "@nestjs/core";
import { formatErrorResponse } from "./errors.js";

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpExceptionFilter.name);

  constructor(@Inject(HttpAdapterHost) private readonly adapterHost: HttpAdapterHost) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const response = http.getResponse();
    const formatted = formatErrorResponse(exception);
    if (formatted.shouldLog) {
      this.logger.error(exception);
    }
    this.adapterHost.httpAdapter.reply(response, formatted.body, formatted.status);
  }
}
