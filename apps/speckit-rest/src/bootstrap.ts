import "reflect-metadata";
import type { NestApplicationOptions } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import type { FastifyServerOptions } from "fastify";
import { AppModule, type AppModuleOptions } from "./app.module.js";
import type { Config } from "./common/config.js";

export type App = NestFastifyApplication;

export interface CreateAppOptions extends AppModuleOptions {
  fastifyLogger?: FastifyServerOptions["logger"];
  nestLogger?: NestApplicationOptions["logger"];
}

export interface AppDeps extends Omit<AppModuleOptions, "config"> {
  config: Config;
  logger?: FastifyServerOptions["logger"];
}

export function createFastifyAdapter(logger: FastifyServerOptions["logger"] = false): FastifyAdapter {
  const adapter = new FastifyAdapter({
    logger,
    bodyLimit: 2 * 1024 * 1024,
    exposeHeadRoutes: false,
    routerOptions: { ignoreTrailingSlash: true },
  });

  // Fastify 5 snapshots the active errorHandler at route-registration time, which runs before
  // NestJS installs its global error handler in registerRouterHooks(). Forwarding through a
  // mutable delegate ensures pre-handler body-parse and payload-limit errors on controller routes
  // flow into Nest's ApiExceptionFilter.
  let delegate: ((err: unknown, req: unknown, reply: unknown) => unknown) | undefined;
  const instance = adapter.getInstance();
  instance.setErrorHandler((err, req, reply) => {
    if (delegate) return delegate(err, req, reply);
    throw err;
  });
  instance.setErrorHandler = ((handler: (err: unknown, req: unknown, reply: unknown) => unknown) => {
    delegate = handler;
    return instance;
  }) as typeof instance.setErrorHandler;

  return adapter;
}

export async function createApp(options: CreateAppOptions = {}): Promise<App> {
  const { fastifyLogger = false, nestLogger, ...moduleOptions } = options;
  return NestFactory.create<NestFastifyApplication>(
    AppModule.forRoot(moduleOptions),
    createFastifyAdapter(fastifyLogger),
    {
      abortOnError: false,
      ...(nestLogger !== undefined ? { logger: nestLogger } : {}),
    },
  );
}

/**
 * Create and initialize the NestJS v12 + Fastify 5 application for tests and embedded callers.
 */
export async function buildApp(deps: AppDeps): Promise<App> {
  const { logger = false, ...moduleOptions } = deps;
  const app = await createApp({
    ...moduleOptions,
    fastifyLogger: logger,
    nestLogger: false,
  });
  await app.init();
  return app;
}
