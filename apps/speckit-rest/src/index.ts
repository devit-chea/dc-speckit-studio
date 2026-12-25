import "reflect-metadata";
export { AppModule, type AppModuleOptions } from "./app.module.js";
export {
  buildApp,
  createApp,
  createFastifyAdapter,
  type App,
  type AppDeps,
  type CreateAppOptions,
} from "./bootstrap.js";
export { VERSION } from "./common/version.js";
export { APP_CONFIG_KEY, APP_CONFIG_NAMESPACE, envSchema, loadConfig, type Config } from "./common/config.js";
export {
  deriveApiKeyId,
  generateApiKey,
  resolveApiKeys,
  type ApiKeyIdentity,
  type ApiKeyInput,
} from "./modules/auth/auth.helpers.js";
export { buildOpenApi } from "./modules/meta/openapi.js";
export { detectVerifyTargets } from "./modules/verify/verify.service.js";
