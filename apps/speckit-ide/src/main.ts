import "reflect-metadata";
import { Logger } from "@nestjs/common";
import { createIdeApp } from "./bootstrap.js";
import type { IdeConfig, LoadedApiKeys } from "./common/config.js";
import { IDE_API_KEYS, IDE_CONFIG, IDE_VERSION } from "./common/tokens.js";

async function bootstrap(): Promise<void> {
  const logger = new Logger("Bootstrap");
  const app = await createIdeApp({
    fastifyLogger: {
      level: process.env.LOG_LEVEL || "info",
      redact: ["req.headers.authorization"],
    },
  });

  app.enableShutdownHooks();

  const config = app.get<IdeConfig>(IDE_CONFIG);
  const apiKeys = app.get<LoadedApiKeys>(IDE_API_KEYS);

  await app.listen(config.port, config.host);
  const url = await app.getUrl();

  logger.log(`speckit-ide ${IDE_VERSION} listening on ${url} (docs: ${url}/docs)`);
  logger.log(
    `restUrl=${config.restUrl} | apiKeys=${apiKeys.keyCount} (${apiKeys.source}) | mode=read-only`,
  );
}

bootstrap().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  process.stderr.write(`speckit-ide error: ${message}\n`);
  process.exit(1);
});
