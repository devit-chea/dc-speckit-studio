import { Module, type DynamicModule } from "@nestjs/common";
import { APP_FILTER, APP_GUARD } from "@nestjs/core";
import { loadIdeConfig, resolveApiKeys, type IdeConfig } from "./common/config.js";
import { HttpExceptionFilter } from "./common/http-exception.filter.js";
import { IDE_API_KEYS, IDE_CONFIG, IDE_PROJECT_RESOLVER } from "./common/tokens.js";
import { IdeAuthGuard } from "./modules/auth/auth.guard.js";
import { AuthModule } from "./modules/auth/auth.module.js";
import { OriginGuard } from "./modules/auth/origin.guard.js";
import { IdeModule } from "./modules/ide/ide.module.js";
import { RestProjectResolver, type ProjectResolver } from "./modules/ide/project-resolver.service.js";
import { MetaModule } from "./modules/meta/meta.module.js";

export interface AppModuleOptions {
  config?: Partial<IdeConfig>;
  projectResolver?: ProjectResolver;
}

@Module({})
export class AppModule {
  static forRoot(options: AppModuleOptions = {}): DynamicModule {
    const resolvedConfig = loadIdeConfig(process.env, options.config);
    const loadedKeys = resolveApiKeys(resolvedConfig);

    return {
      module: AppModule,
      global: true,
      imports: [AuthModule, MetaModule, IdeModule],
      providers: [
        { provide: IDE_CONFIG, useValue: resolvedConfig },
        { provide: IDE_API_KEYS, useValue: loadedKeys },
        options.projectResolver
          ? { provide: IDE_PROJECT_RESOLVER, useValue: options.projectResolver }
          : { provide: IDE_PROJECT_RESOLVER, useClass: RestProjectResolver },
        { provide: APP_GUARD, useClass: OriginGuard },
        { provide: APP_GUARD, useClass: IdeAuthGuard },
        { provide: APP_FILTER, useClass: HttpExceptionFilter },
      ],
      exports: [IDE_CONFIG, IDE_API_KEYS, IDE_PROJECT_RESOLVER],
    };
  }
}
