import { Inject, Injectable, type OnModuleInit } from "@nestjs/common";
import { HttpAdapterHost } from "@nestjs/core";
import scalarApiReference from "@scalar/fastify-api-reference";
import type { FastifyInstance } from "fastify";
import { VERSION } from "../../common/version.js";
import { buildOpenApi } from "./openapi.js";

/**
 * Registers Scalar API Reference + integrated API Client at `/docs`.
 * Serves the Scalar JS bundle locally (`/docs/js/scalar.js`) with zero external CDN calls.
 */
@Injectable()
export class DocsService implements OnModuleInit {
  constructor(@Inject(HttpAdapterHost) private readonly adapterHost: HttpAdapterHost) {}

  async onModuleInit(): Promise<void> {
    const fastify = this.adapterHost.httpAdapter?.getInstance<FastifyInstance>();
    if (!fastify) return;
    await fastify.register(scalarApiReference, {
      routePrefix: "/docs",
      logLevel: "silent",
      configuration: {
        title: "Spec Kit REST — API Reference",
        content: () => buildOpenApi(VERSION),
        theme: "default",
        darkMode: true,
        defaultHttpClient: { targetKey: "shell", clientKey: "curl" },
        authentication: {
          preferredSecurityScheme: "bearerAuth",
        },
        persistAuth: true,
      },
    });
  }
}
