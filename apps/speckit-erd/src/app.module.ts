import { Module, type DynamicModule } from "@nestjs/common";
import { APP_FILTER, APP_GUARD } from "@nestjs/core";
import { ApiExceptionFilter } from "./common/api-exception.filter.js";
import { ErdAuthGuard } from "./common/auth.guard.js";
import { loadErdConfig, resolveApiKeys, type ErdConfig } from "./common/config.js";
import { ERD_API_KEYS, ERD_CONFIG } from "./common/tokens.js";
import { DatabaseModule } from "./db/database.module.js";
import { ErdModule } from "./modules/erd/erd.module.js";
import { HealthController } from "./modules/meta/health.controller.js";

export interface AppModuleOptions {
  config?: Partial<ErdConfig>;
}

@Module({})
export class AppModule {
  static forRoot(options: AppModuleOptions = {}): DynamicModule {
    const resolvedConfig = loadErdConfig(process.env, options.config);
    const loadedKeys = resolveApiKeys(resolvedConfig);

    return {
      module: AppModule,
      global: true,
      imports: [DatabaseModule, ErdModule],
      controllers: [HealthController],
      providers: [
        { provide: ERD_CONFIG, useValue: resolvedConfig },
        { provide: ERD_API_KEYS, useValue: loadedKeys },
        { provide: APP_GUARD, useClass: ErdAuthGuard },
        { provide: APP_FILTER, useClass: ApiExceptionFilter },
      ],
      exports: [ERD_CONFIG, ERD_API_KEYS],
    };
  }
}
