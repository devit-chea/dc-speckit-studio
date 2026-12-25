import { Inject, Injectable, type CallHandler, type ExecutionContext, type NestInterceptor } from "@nestjs/common";
import { HttpAdapterHost } from "@nestjs/core";
import { map, type Observable } from "rxjs";

/**
 * Platform-agnostic return wrapper allowing controllers and services to declare dynamic
 * HTTP status codes and response headers without injecting adapter-specific reply objects.
 */
export class HttpResponse<T = unknown> {
  constructor(
    public readonly body: T,
    public readonly status: number,
    public readonly headers?: Record<string, string>,
  ) {}
}

export function httpResponse<T>(body: T, status: number, headers?: Record<string, string>): HttpResponse<T> {
  return new HttpResponse(body, status, headers);
}

@Injectable()
export class HttpResponseInterceptor implements NestInterceptor {
  constructor(@Inject(HttpAdapterHost) private readonly adapterHost: HttpAdapterHost) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    return next.handle().pipe(
      map((value) => {
        if (!(value instanceof HttpResponse)) return value;
        const adapter = this.adapterHost.httpAdapter;
        const response = context.switchToHttp().getResponse();
        if (value.headers) {
          for (const [name, headerValue] of Object.entries(value.headers)) {
            adapter.setHeader(response, name, headerValue);
          }
        }
        adapter.status(response, value.status);
        return value.body;
      }),
    );
  }
}
