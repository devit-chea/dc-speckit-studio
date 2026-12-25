import "reflect-metadata";
import { Logger } from "@nestjs/common";
import { createErdApp } from "./bootstrap.js";
import type { ErdConfig, LoadedApiKeys } from "./common/config.js";
import { ERD_API_KEYS, ERD_CONFIG, ERD_DATABASE, ERD_VERSION } from "./common/tokens.js";
import type { ErdDatabase } from "./db/database.js";

async function bootstrap(): Promise<void> {
  const logger = new Logger("Bootstrap");
  const app = await createErdApp({
    fastifyLogger: {
      level: process.env.LOG_LEVEL || "info",
      redact: ["req.headers.authorization"],
    },
  });

  app.enableShutdownHooks();

  const config = app.get<ErdConfig>(ERD_CONFIG);
  const apiKeys = app.get<LoadedApiKeys>(ERD_API_KEYS);
  const database = app.get<ErdDatabase>(ERD_DATABASE);

  await app.listen(config.port, config.host);
  const url = await app.getUrl();

  logger.log(`speckit-erd ${ERD_VERSION} listening on ${url} (docs: ${url}/docs)`);
  logger.log(
    `db=${database.location} | apiKeys=${apiKeys.keyCount} (${apiKeys.source}) | mode=${config.readonly ? "read-only" : "read-write"}`,
  );
}

bootstrap().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  process.stderr.write(`speckit-erd error: ${message}\n`);
  process.exit(1);
});
