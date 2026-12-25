import { Module, type DynamicModule } from "@nestjs/common";
import { APP_CONFIG_KEY, type Config } from "../../common/config.js";
import { KOKORO_SPEECH_RUNTIME } from "../../common/tokens.js";
import { KokoroWorkerRuntime } from "./kokoro-worker.runtime.js";
import { SpeechController } from "./speech.controller.js";
import { SpeechService } from "./speech.service.js";
import type { KokoroSpeechRuntime } from "./speech.runtime.js";

export interface SpeechModuleOptions {
  runtime?: KokoroSpeechRuntime;
}

@Module({})
export class SpeechModule {
  static forRoot(options: SpeechModuleOptions = {}): DynamicModule {
    return {
      module: SpeechModule,
      controllers: [SpeechController],
      providers: [
        {
          provide: KOKORO_SPEECH_RUNTIME,
          useFactory: (config: Config): KokoroSpeechRuntime =>
            options.runtime ?? new KokoroWorkerRuntime({ modelDir: config.kokoroModelDir }),
          inject: [APP_CONFIG_KEY],
        },
        SpeechService,
      ],
      exports: [SpeechService],
    };
  }
}
