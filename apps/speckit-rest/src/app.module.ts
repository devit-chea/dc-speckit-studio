import { Module, type DynamicModule, type MiddlewareConsumer, type NestModule } from "@nestjs/common";
import { ConfigModule, registerAs } from "@nestjs/config";
import type { SbxCli } from "@speckit-studio/sandbox-sdk";
import { checkSpecifyVersion } from "@speckit-studio/specify-cli";
import {
  APP_CONFIG_KEY,
  APP_CONFIG_NAMESPACE,
  createStaticAppConfig,
  defaultStateBaseDir,
  envSchema,
  loadConfig,
  type Config,
} from "./common/config.js";
import { CoreModule } from "./common/core.module.js";
import { StartupLifecycleService } from "./common/startup-lifecycle.service.js";
import {
  API_KEY_OPTIONS,
  FOLDER_PICKER,
  PROJECTS_OVERRIDE,
  SBX_CLI,
  SPECIFY_VERSION,
  STANDALONE_BOOT,
} from "./common/tokens.js";
import type { ApiKeyInput } from "./common/types.js";
import { resolveApiKeys } from "./modules/auth/auth.helpers.js";
import { AuthModule } from "./modules/auth/auth.module.js";
import type { ApiKeyOptions } from "./modules/auth/auth.types.js";
import { OriginPerimeterMiddleware } from "./modules/auth/origin-perimeter.middleware.js";
import { CommandsModule } from "./modules/commands/commands.module.js";
import { DictationModule } from "./modules/dictation/dictation.module.js";
import type { HexDictationRuntime } from "./modules/dictation/hex-dictation.runtime.js";
import { FoldersModule } from "./modules/folders/folders.module.js";
import type { FolderPicker } from "./modules/folders/folders.service.js";
import { GroupsModule } from "./modules/groups/groups.module.js";
import { JobsModule } from "./modules/jobs/jobs.module.js";
import { McpModule } from "./modules/mcp/mcp.module.js";
import { MetaModule } from "./modules/meta/meta.module.js";
import type { ProjectRegistry } from "./modules/projects/project-registry.service.js";
import { ProjectsModule } from "./modules/projects/projects.module.js";
import { SddModule } from "./modules/sdd/sdd.module.js";
import { SharesModule } from "./modules/shares/shares.module.js";
import { SpeechModule } from "./modules/speech/speech.module.js";
import type { KokoroSpeechRuntime } from "./modules/speech/speech.runtime.js";
import { TelemetryMiddleware } from "./modules/telemetry/telemetry.middleware.js";
import { TelemetryModule } from "./modules/telemetry/telemetry.module.js";
import { VerifyModule } from "./modules/verify/verify.module.js";
import { WorkspacesModule } from "./modules/workspaces/workspaces.module.js";

export interface AppModuleOptions {
  config?: Config;
  apiKeys?: string | ApiKeyInput[];
  specifyVersion?: string;
  projects?: ProjectRegistry;
  folderPicker?: FolderPicker | null;
  sbxCli?: SbxCli;
  hexDictationRuntime?: HexDictationRuntime;
  kokoroSpeechRuntime?: KokoroSpeechRuntime;
  /** When true (default when `config` is passed), skip reading `.env` files. */
  ignoreEnvFile?: boolean;
  /** Default `stateDir` to `$XDG_STATE_HOME/speckit-rest` when loading from env. */
  defaultStateDir?: boolean;
  /** Check `specify version --json` during NestJS DI bootstrap unless skipped in config. */
  checkVersionOnBoot?: boolean;
  /** Run standalone server startup hooks (missing root warnings + orphan sandbox sweep). */
  standaloneBoot?: boolean;
}

@Module({})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(TelemetryMiddleware, OriginPerimeterMiddleware).forRoutes("{*path}");
  }

  static forRoot(options: AppModuleOptions = {}): DynamicModule {
    const useStaticConfig = options.config !== undefined;
    const envAppConfig = registerAs(APP_CONFIG_NAMESPACE, (): Config =>
      loadConfig(
        process.env,
        options.defaultStateDir && !process.env.SPECKIT_REST_STATE_DIR
          ? { stateDir: defaultStateBaseDir(process.env) }
          : {},
      ),
    );

    const configModule = useStaticConfig
      ? ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: options.ignoreEnvFile ?? true,
          skipProcessEnv: true,
          load: [createStaticAppConfig(options.config!)],
        })
      : ConfigModule.forRoot({
          isGlobal: true,
          envFilePath: [".env.local", ".env"],
          ignoreEnvFile: options.ignoreEnvFile ?? false,
          validationSchema: envSchema,
          load: [envAppConfig],
        });

    return {
      module: AppModule,
      global: true,
      imports: [
        configModule,
        CoreModule,
        TelemetryModule,
        AuthModule,
        MetaModule,
        ProjectsModule,
        GroupsModule,
        FoldersModule,
        CommandsModule,
        JobsModule,
        SddModule,
        SharesModule,
        WorkspacesModule,
        VerifyModule,
        McpModule,
        DictationModule.forRoot({ runtime: options.hexDictationRuntime }),
        SpeechModule.forRoot({ runtime: options.kokoroSpeechRuntime }),
      ],
      providers: [
        {
          provide: API_KEY_OPTIONS,
          useFactory: (config: Config): ApiKeyOptions => {
            if (typeof options.apiKeys === "string") {
              return { keys: [{ name: "default", key: options.apiKeys }] };
            }
            if (Array.isArray(options.apiKeys)) {
              return { keys: options.apiKeys };
            }
            return { keys: resolveApiKeys(config) };
          },
          inject: [APP_CONFIG_KEY],
        },
        {
          provide: SPECIFY_VERSION,
          useFactory: async (config: Config): Promise<string | undefined> => {
            if (options.specifyVersion !== undefined) return options.specifyVersion;
            if (!options.checkVersionOnBoot || config.skipVersionCheck) return undefined;
            return checkSpecifyVersion(config.specifyBin, config.minSpecifyVersion, config.roots[0] ?? process.cwd());
          },
          inject: [APP_CONFIG_KEY],
        },
        { provide: PROJECTS_OVERRIDE, useValue: options.projects },
        { provide: FOLDER_PICKER, useValue: options.folderPicker },
        { provide: SBX_CLI, useValue: options.sbxCli },
        { provide: STANDALONE_BOOT, useValue: options.standaloneBoot ?? false },
        StartupLifecycleService,
      ],
      exports: [
        API_KEY_OPTIONS,
        SPECIFY_VERSION,
        PROJECTS_OVERRIDE,
        FOLDER_PICKER,
        SBX_CLI,
        STANDALONE_BOOT,
      ],
    };
  }
}
