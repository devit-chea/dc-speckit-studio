import "reflect-metadata";
import path from "node:path";
import { Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createApp } from "./bootstrap.js";
import { APP_CONFIG_NAMESPACE, type Config } from "./common/config.js";
import { API_KEY_OPTIONS, SPECIFY_VERSION } from "./common/tokens.js";
import { VERSION } from "./common/version.js";
import type { ApiKeyOptions } from "./modules/auth/auth.types.js";

async function bootstrap(): Promise<void> {
  const logger = new Logger("Bootstrap");
  const app = await createApp({
    defaultStateDir: true,
    checkVersionOnBoot: true,
    standaloneBoot: true,
    fastifyLogger: {
      level: process.env.LOG_LEVEL || "info",
      redact: ["req.headers.authorization", 'req.headers["x-share-token"]'],
    },
  });

  app.enableShutdownHooks();

  const config = app.get(ConfigService).getOrThrow<Config>(APP_CONFIG_NAMESPACE);
  const apiKeyOptions = app.get<ApiKeyOptions>(API_KEY_OPTIONS);
  const specifyVersion = app.get<string | undefined>(SPECIFY_VERSION);

  await app.listen(config.port, config.host);

  const url = await app.getUrl();
  const keyCount = apiKeyOptions.keys.length;
  const keySource = config.apiKey || config.apiKeys ? "env" : config.apiKeyFile;

  logger.log(`speckit-rest ${VERSION} listening on ${url} (docs: ${url}/docs)`);
  logger.log(
    `specify=${specifyVersion ?? "skipped"} | roots=${config.roots.length ? config.roots.join(path.delimiter) : "none"} | state=${config.stateDir ?? "in-memory"} | apiKeys=${keyCount} (${keySource}) | mode=${config.readonly ? "read-only" : "read-write"}${config.allowTrust ? ",allow-trust" : ""}`,
  );
}

bootstrap().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  process.stderr.write(`error: ${message}\n`);
  process.exit(1);
});
