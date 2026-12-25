# Contract: `speckit-rest` Bootstrap & Programmatic API

**Feature**: `012-simplify-nestjs-bootstrap`  
**Date**: 2026-12-05

## 1. HTTP Contract Parity (Unchanged)

This feature introduces **zero** breaking changes to the HTTP surface:
- All `/v1/*` REST routes, `/healthz`, and offline Scalar `/docs/` endpoints behave identically.
- All structured error envelopes (`{ ok: false, error: { code, message, details? } }`) and HTTP status codes remain unchanged.
- All localhost security perimeter rules (`Host` allow-list including dynamically bound ephemeral port `0`, `Origin`/CSRF check, constant-time SHA-256 bearer verification, `@nestjs/authorization` deny-by-default policies, `SessionIsolationPolicy` route confinement, and `@nestjs/throttler` rate limiting) remain unchanged.

## 2. Programmatic TypeScript API (`speckit-rest` Package Exports)

Exported from `apps/speckit-rest/src/bootstrap.ts` and re-exported at the package entry point `apps/speckit-rest/src/index.ts`:

```ts
export type App = NestFastifyApplication;

export interface CreateAppOptions extends AppModuleOptions {
  fastifyLogger?: FastifyServerOptions["logger"];
  nestLogger?: NestApplicationOptions["logger"];
}

export interface AppDeps extends Omit<AppModuleOptions, "config" | "token"> {
  config: Config;
  token: string;
  logger?: FastifyServerOptions["logger"];
}

export function createFastifyAdapter(
  logger?: FastifyServerOptions["logger"],
): FastifyAdapter;

export function createApp(options?: CreateAppOptions): Promise<App>;

export function buildApp(deps: AppDeps): Promise<App>;
```

### Behavioral Guarantees

| Function | Guarantee |
|---|---|
| `createFastifyAdapter(logger?)` | Single source of truth for Fastify 5 adapter configuration: `bodyLimit: 2 * 1024 * 1024`, `exposeHeadRoutes: false`, `routerOptions: { ignoreTrailingSlash: true }`, and `logger` (default `false`). |
| `createApp(options?)` | Creates a `NestFastifyApplication` using `AppModule.forRoot(...)`, `createFastifyAdapter(fastifyLogger)`, and `{ abortOnError: false }` without calling `init()` or `listen()`, allowing callers (such as `main.ts`) to configure shutdown hooks before `listen()`. |
| `buildApp(deps)` | Calls `createApp({ ...moduleOptions, fastifyLogger: logger, nestLogger: false })`, awaits `app.init()`, and returns the native `NestFastifyApplication` directly. Leaves standalone boot housekeeping off by default (`standaloneBoot: false`). |

## 3. Caller Migration Contract (Monorepo Consumers)

Programmatic callers migrate from legacy facade properties to native `NestFastifyApplication` methods:

| Legacy Facade Usage (Removed) | Native NestJS API (Canonical) |
|---|---|
| `app.nestApp.get(Token)` | `app.get(Token)` |
| `app.jobs` | `app.get(JobStore)` |
| `app.sessionTokens` | `app.get(SessionTokenStore)` |
| `await app.listen({ host: "127.0.0.1", port: 0 }); const addr = app.server.address();` | `await app.listen(0, "127.0.0.1"); const baseUrl = await app.getUrl();` |
| `app.get("/v1/custom-test", handler)` | `Test.createTestingModule({ imports: [AppModule.forRoot(...)], controllers: [CustomTestController] })` + `createFastifyAdapter()` |
| `app.inject(...)` | `app.inject(...)` *(unchanged — native on `NestFastifyApplication`)* |
| `await app.close()` | `await app.close()` *(unchanged — natively idempotent)* |

## 4. Standalone Server Entry Point Contract (`apps/speckit-rest/src/main.ts`)

- Calls `createApp({ defaultStateDir: true, checkVersionOnBoot: true, standaloneBoot: true, fastifyLogger: { level: process.env.LOG_LEVEL || "info", redact: ["req.headers.authorization"] } })`.
- Enables graceful signal shutdown via `app.enableShutdownHooks()`.
- Binds via `await app.listen(config.port, config.host)` and resolves the reported URL via `await app.getUrl()`.
- Emits startup summary logs via NestJS `Logger("Bootstrap")` without leaking bearer tokens or raw secrets.
- Catches startup errors (invalid env, unsupported `specify` version, bind errors), writes `error: <message>\n` to `stderr`, and exits with status code `1`.
