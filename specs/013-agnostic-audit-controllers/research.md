# Research & Architectural Decisions: HTTP-Adapter-Agnostic Telemetry & Controller Architecture

**Feature**: `013-agnostic-audit-controllers`  
**Date**: 2026-12-05

## 1. Adapter-Agnostic Request Telemetry (`TelemetryModule`, `AsyncLocalStorage`, `NestMiddleware`, `APP_INTERCEPTOR`)

- **Decision**: Replace `src/common/audit.ts` (`WeakMap<FastifyRequest, ...>` + `fastify.addHook("onRequest" | "onResponse")`) with a dedicated `@Global()` `TelemetryModule` (`apps/speckit-rest/src/modules/telemetry/`) composed of:
  1. `TelemetryContext` backed by Node's `AsyncLocalStorage<TelemetryRequestState>` plus a `WeakMap<object, TelemetryRequestState>` keyed on the standard Node `IncomingMessage` (`(req as { raw?: object }).raw ?? req`).
  2. `TelemetryMiddleware` (`implements NestMiddleware`), registered first on `"{*path}"` via `AppModule.configure(consumer)`. Initializes `TelemetryRequestState`, binds `res.once("finish", ...)` on standard Node `ServerResponse` to emit **exactly one** append-only `0600` JSONL `TelemetryEntry` per request, and enters `context.run(req, state, () => next())`.
  3. `@TelemetryMeta(...)` declarative decorator (`SetMetadata`) + global `TelemetryInterceptor` (`APP_INTERCEPTOR`) that merges route metadata and `req.params` (`projectId`, `groupId`) into the active `TelemetryRequestState` (and defensively re-enters ALS if needed).
  4. `TelemetryService` (`setMeta(meta)` and `write(entry)`), injected by domain services/controllers with zero HTTP request parameter passing and safe no-op degradation outside HTTP contexts.
- **Rationale**:
  - Verified in `@nestjs/platform-fastify@^12.6.3` (`fastify-adapter.js` lines 1020–1092, 1408–1423) and `@fastify/middie@9.3.9` (`index.js` lines 40–135): `@fastify/middie` executes Nest middleware inside Fastify's `onRequest` hook (before routing, `404` handling, and body parsing) AND propagates middleware to encapsulated plugin contexts (such as `/docs`), handing `(req.raw, reply.raw, next)` (`IncomingMessage`, `ServerResponse`).
  - On Express (`@nestjs/platform-express`), `NestMiddleware` receives `(req, res, next)` which are already `IncomingMessage` and `ServerResponse`.
  - Using `res.once("finish", ...)` on `ServerResponse` guarantees single-writer, exactly-once telemetry across normal controller responses, `204 No Content`, thrown errors via `ApiExceptionFilter`, pre-routing rejections (`401`/`403`/`429`), `404` unknown routes, 93 dynamic CLI routes, and `@Sse()` streams.
  - Using `forRoutes("{*path}")` satisfies `path-to-regexp` v8 on both Express 5 and `@fastify/middie` v9 with zero `LegacyRouteConverter` warnings.
- **Alternatives considered**:
  - Recording telemetry inside `APP_INTERCEPTOR` only: Rejected because pre-routing security denials (`401`/`403`/`429`), `404` unknown routes, and `CommandsModule` dynamic routes bypass controller interceptors.
  - Request-scoped NestJS providers (`Scope.REQUEST`): Rejected because request-scoping bubbles up to every consumer controller/service, harming performance and complicating singleton stores (`JobStore`, `ProjectRegistry`). `AsyncLocalStorage` gives O(1) request isolation with singleton services.

## 2. Adapter-Agnostic Pre-Routing Localhost Security Perimeter (`SecurityMiddleware`)

- **Decision**: Replace `src/modules/auth/security-lifecycle.service.ts` (Fastify `onListen` + `onRequest` hooks and mutable `RUNTIME_PORT` token) with `SecurityMiddleware implements NestMiddleware` registered immediately after `TelemetryMiddleware` on `"{*path}"`.
- **Rationale**:
  - Runs pre-routing on every path (including unmatched `404` routes and `/docs/*`) via `NestMiddleware`, preserving the security invariant that invalid `Host`, invalid `Origin`, missing/invalid bearer token (`401`), forbidden session-token route (`403`), and rate limits (`429`) reject BEFORE `404`.
  - Resolves dynamically assigned ephemeral ports (`SPECKIT_REST_PORT=0`) by reading `this.adapterHost.httpAdapter?.getHttpServer()?.address()` (standard Node `net.Server.address()` guaranteed by `HttpServer.getHttpServer()`), eliminating the Fastify `onListen` hook and `RUNTIME_PORT` token entirely.
  - Writes denial envelopes directly via standard Node `ServerResponse` (`res.statusCode`, `res.setHeader`, `res.end(JSON.stringify(...))`) without calling `next()`, which cleanly terminates both Fastify (`@fastify/middie`) and Express requests and triggers `TelemetryMiddleware`'s `res.once("finish")` listener.
- **Alternatives considered**:
  - Implementing perimeter checks as a NestJS `Guard`: Rejected because NestJS guards only execute for matched routes, which would allow `404` responses to leak route existence to unauthenticated or bad-`Host` callers (violating Constitution Principle II and existing perimeter tests).

## 3. Adapter-Agnostic Dynamic HTTP Status & Headers (`HttpResponse` + `HttpResponseInterceptor`)

- **Decision**: Introduce a lightweight `HttpResponse<T>` value wrapper (`httpResponse(body, status, headers?)`) in `apps/speckit-rest/src/common/http-response.ts` paired with a global `HttpResponseInterceptor` (`APP_INTERCEPTOR`) that applies headers and status via `HttpAdapterHost.httpAdapter.setHeader(res, k, v)` and `HttpAdapterHost.httpAdapter.status(res, status)` and returns `value.body`.
- **Rationale**:
  - Eliminates every `@Res({ passthrough: true }) reply: FastifyReply` across `ProjectsController`, `JobsController`, `VerifyController`, `SddController`, `BugsController`, `AssessmentsController`, `VerifyService`, `SddCommandsService`, and `SddSessionsService`.
  - Uses only `HttpServer.status()` and `HttpServer.setHeader()` from `@nestjs/common`, which are implemented uniformly by Fastify, Express, and every `AbstractHttpAdapter`.
- **Alternatives considered**:
  - Returning raw Express/Fastify response helpers or mutating `@Res({ passthrough: true }) res: unknown`: Rejected because `reply.code()` (Fastify) vs `res.status()` (Express) are incompatible across adapters.

## 4. Platform-Agnostic SSE Streaming (`@Sse(":id/events")`)

- **Decision**: Convert `JobsController.events()` from manual `reply.hijack()` / `reply.raw.writeHead()` / `req.raw.on("close")` to NestJS's native `@Sse(":id/events")` decorator returning `Observable<MessageEvent>` (RxJS `Observable`, already a direct dependency of `apps/speckit-rest`).
- **Rationale**:
  - Verified in `@nestjs/core@^12.6.3` (`router/sse-stream.js`): `SseStream` natively writes `Content-Type: text/event-stream`, `Cache-Control`, `Connection: keep-alive`, and `X-Accel-Buffering: no`, formats `{ type, data }` as `event: <type>\nid: <n>\ndata: <json>\n\n`, formats `{ comment: "ping" }` as `: ping\n\n`, completes the stream when `subscriber.complete()` is called, and invokes the Observable's teardown function automatically on client disconnect—identically on Fastify and Express.
  - Authorization and `404` checks run before returning the `Observable`, so missing/unauthorized jobs still return canonical `404` JSON envelopes via `ApiExceptionFilter`.
- **Alternatives considered**:
  - Writing directly to `ServerResponse` via `@Res()`: Rejected because manual socket hijacking differs between Fastify (`reply.hijack()`) and Express (`res.flushHeaders()`).

## 5. Adapter-Agnostic Dynamic 93-Command CLI Route Registration (`CommandsModule` + `CommandExecutorService`)

- **Decision**: Refactor `CommandsModule.onModuleInit()` to register all 93 `COMMANDS` through `HttpAdapterHost.httpAdapter` verb methods (`get`, `post`, `put`, `patch`, `delete`), sending responses via `httpAdapter.setHeader()` + `httpAdapter.reply()`, and refactor `CommandExecutorService.execute(spec, input)` into a pure domain method taking `{ actor, params, query, body }` and returning `Promise<HttpResponse<unknown>>`.
- **Rationale**:
  - `HttpServer` (`@nestjs/common`) guarantees `get`, `post`, `put`, `patch`, `delete`, `setHeader`, and `reply` across all NestJS adapters.
  - Wrapping handler execution in `try/catch` calling `formatErrorResponse(err)` + `httpAdapter.reply()` guarantees identical canonical error envelopes on both Fastify and Express without relying on adapter-specific async rejection propagation.
  - `CommandExecutorService` attaches telemetry via `this.telemetry.setMeta({ project: projectId, sandboxed: false })` with zero `req`/`reply` references.
- **Alternatives considered**:
  - Generating 93 controller methods dynamically via reflection: Rejected as overly complex compared to `HttpAdapterHost`'s official verb methods.

## 6. Adapter-Agnostic Global Exception Filter & Auth Decorators

- **Decision**:
  - Update `ApiExceptionFilter` (`src/common/api-exception.filter.ts`) to inject `HttpAdapterHost` and use `this.adapterHost.httpAdapter.reply(response, formatted.body, formatted.status)` plus NestJS `Logger`.
  - Remove `FastifyRequest` from `src/modules/auth/auth.decorators.ts` (type `req` structurally as `{ params?: Record<string, string> }`) and add `@CurrentAuth()` (`createParamDecorator`) backed by `TelemetryContext` so controllers receive `AuthContext` directly without `@Req()`.
- **Rationale**: Eliminates the last remaining `fastify` imports in `common/` and `modules/auth/`.

## 7. Approved Clean Rename (`audit` → `telemetry`)

- **Decision**: Rename all `audit` identifiers across `apps/speckit-rest`, `packages/client`, tests, and docs with zero legacy aliases:
  - Env var: `SPECKIT_REST_AUDIT_LOG` → `SPECKIT_REST_TELEMETRY_LOG`
  - Config field: `Config.auditLog` → `Config.telemetryLog`
  - `GET /v1/server` field: `auditLog` → `telemetryLog` (and `ServerInfo.telemetryLog` in `packages/client/src/types.ts`)
  - Files & classes: delete `src/common/audit.ts` → create `src/modules/telemetry/*`; rename `test/audit.test.ts` → `test/telemetry.test.ts`.
- **Rationale**: Explicitly approved by the stakeholder during `/speckit-clarify` (Session 2026-12-05, Q1 Option B).
