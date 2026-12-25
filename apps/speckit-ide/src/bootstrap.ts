import "reflect-metadata";
import type { NestApplicationOptions } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import scalarApiReference from "@scalar/fastify-api-reference";
import type { FastifyServerOptions } from "fastify";
import { AppModule, type AppModuleOptions } from "./app.module.js";
import type { IdeConfig } from "./common/config.js";
import type { ProjectResolver } from "./modules/ide/project-resolver.service.js";
import { buildIdeOpenApiDocument } from "./modules/meta/openapi.js";

export type IdeApp = NestFastifyApplication;

export interface CreateIdeAppOptions extends AppModuleOptions {
  fastifyLogger?: FastifyServerOptions["logger"];
  nestLogger?: NestApplicationOptions["logger"];
  enableDocs?: boolean;
}

export function createFastifyAdapter(logger: FastifyServerOptions["logger"] = false): FastifyAdapter {
  const adapter = new FastifyAdapter({
    logger,
    bodyLimit: 1024 * 1024,
    exposeHeadRoutes: false,
    routerOptions: { ignoreTrailingSlash: true },
  });

  let delegate: ((err: unknown, req: unknown, reply: unknown) => unknown) | undefined;
  const instance = adapter.getInstance();
  instance.addHook("onRequest", async (req, reply) => {
    const method = req.method.toUpperCase();
    if (method !== "GET" && method !== "HEAD" && method !== "OPTIONS") {
      reply.code(403).send({
        ok: false,
        error: { code: "readonly_mode", message: "speckit-ide is strictly read-only" },
      });
      return reply;
    }
  });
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

export async function createIdeApp(options: CreateIdeAppOptions = {}): Promise<IdeApp> {
  const { fastifyLogger = false, nestLogger, enableDocs = true, ...moduleOptions } = options;
  const adapter = createFastifyAdapter(fastifyLogger);

  if (enableDocs) {
    const fastify = adapter.getInstance();
    const openApiDoc = buildIdeOpenApiDocument();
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

export async function buildIdeApp(
  config: Partial<IdeConfig> = {},
  projectResolver?: ProjectResolver,
): Promise<IdeApp> {
  const app = await createIdeApp({
    config,
    ...(projectResolver ? { projectResolver } : {}),
    fastifyLogger: false,
    nestLogger: false,
    enableDocs: false,
  });
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  return app;
}
