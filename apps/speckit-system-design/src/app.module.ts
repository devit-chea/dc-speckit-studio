import { Module, type DynamicModule } from "@nestjs/common";
import { APP_FILTER, APP_GUARD } from "@nestjs/core";
import { AuditLogService } from "./common/audit-log.service.js";
import { SdAuthGuard } from "./common/auth.guard.js";
import { loadSystemDesignConfig, resolveApiKeys, type SystemDesignConfig } from "./common/config.js";
import { HttpExceptionFilter } from "./common/http-exception.filter.js";
import { OriginGuard } from "./common/origin.guard.js";
import { SD_API_KEYS, SD_CONFIG } from "./common/tokens.js";
import { DatabaseModule } from "./db/database.module.js";
import { MetaController } from "./modules/meta/meta.controller.js";
import { SystemDesignModule } from "./modules/system-design/sd.module.js";

export interface AppModuleOptions {
  config?: Partial<SystemDesignConfig>;
}

@Module({})
export class AppModule {
  static forRoot(options: AppModuleOptions = {}): DynamicModule {
    const resolvedConfig = loadSystemDesignConfig(process.env, options.config);
    const loadedKeys = resolveApiKeys(resolvedConfig);

    return {
      module: AppModule,
      global: true,
      imports: [DatabaseModule, SystemDesignModule],
      controllers: [MetaController],
      providers: [
        { provide: SD_CONFIG, useValue: resolvedConfig },
        { provide: SD_API_KEYS, useValue: loadedKeys },
        AuditLogService,
        { provide: APP_GUARD, useClass: OriginGuard },
        { provide: APP_GUARD, useClass: SdAuthGuard },
        { provide: APP_FILTER, useClass: HttpExceptionFilter },
      ],
      exports: [SD_CONFIG, SD_API_KEYS, AuditLogService],
    };
  }
}
