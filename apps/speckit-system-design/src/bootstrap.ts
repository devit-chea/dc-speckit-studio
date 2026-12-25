import "reflect-metadata";
import type { NestApplicationOptions } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import scalarApiReference from "@scalar/fastify-api-reference";
import type { FastifyServerOptions } from "fastify";
import { AppModule, type AppModuleOptions } from "./app.module.js";
import type { SystemDesignConfig } from "./common/config.js";
import { buildSystemDesignOpenApiDocument } from "./modules/meta/openapi.js";

export type SystemDesignApp = NestFastifyApplication;

export interface CreateSystemDesignAppOptions extends AppModuleOptions {
  fastifyLogger?: FastifyServerOptions["logger"];
  nestLogger?: NestApplicationOptions["logger"];
  enableDocs?: boolean;
}

export function createFastifyAdapter(logger: FastifyServerOptions["logger"] = false): FastifyAdapter {
  const adapter = new FastifyAdapter({
    logger,
    bodyLimit: 25 * 1024 * 1024,
    exposeHeadRoutes: false,
    routerOptions: { ignoreTrailingSlash: true },
  });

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

export async function createSystemDesignApp(options: CreateSystemDesignAppOptions = {}): Promise<SystemDesignApp> {
  const { fastifyLogger = false, nestLogger, enableDocs = true, ...moduleOptions } = options;
  const adapter = createFastifyAdapter(fastifyLogger);

  if (enableDocs) {
    const fastify = adapter.getInstance();
    const openApiDoc = buildSystemDesignOpenApiDocument();
    fastify.get("/openapi.json", async () => openApiDoc);
    await fastify.register(scalarApiReference, {
      routePrefix: "/docs",
      configuration: {
        spec: { content: openApiDoc },
      },
    });
  }

  return NestFactory.create<NestFastifyApplication>(AppModule.forRoot(moduleOptions), adapter, {
    abortOnError: false,
    ...(nestLogger !== undefined ? { logger: nestLogger } : {}),
  });
}

export async function buildSystemDesignApp(config: Partial<SystemDesignConfig>): Promise<SystemDesignApp> {
  const app = await createSystemDesignApp({
    config,
    fastifyLogger: false,
    nestLogger: false,
    enableDocs: false,
  });
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  return app;
}
