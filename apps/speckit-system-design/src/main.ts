import "reflect-metadata";
import { Logger } from "@nestjs/common";
import { createSystemDesignApp } from "./bootstrap.js";
import type { LoadedApiKeys, SystemDesignConfig } from "./common/config.js";
import { SD_API_KEYS, SD_CONFIG, SD_DATABASE, SD_VERSION } from "./common/tokens.js";
import type { SdDatabase } from "./db/database.js";

async function bootstrap(): Promise<void> {
  const logger = new Logger("Bootstrap");
  const app = await createSystemDesignApp({
    fastifyLogger: {
      level: process.env.LOG_LEVEL || "info",
      redact: ["req.headers.authorization", 'req.headers["x-sd-share-session"]'],
    },
  });

  app.enableShutdownHooks();

  const config = app.get<SystemDesignConfig>(SD_CONFIG);
  const apiKeys = app.get<LoadedApiKeys>(SD_API_KEYS);
  const database = app.get<SdDatabase>(SD_DATABASE);

  await app.listen(config.port, config.host);
  const url = await app.getUrl();

  logger.log(`speckit-system-design ${SD_VERSION} listening on ${url} (docs: ${url}/docs)`);
  logger.log(
    `db=${database.location} | apiKeys=${apiKeys.keyCount} (${apiKeys.source}) | mode=${config.readonly ? "read-only" : "read-write"}`,
  );
}

bootstrap().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  process.stderr.write(`speckit-system-design error: ${message}\n`);
  process.exit(1);
});
