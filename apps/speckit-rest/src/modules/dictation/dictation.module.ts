import { Module, type DynamicModule } from "@nestjs/common";
import { HEX_DICTATION_RUNTIME } from "../../common/tokens.js";
import { DictationController } from "./dictation.controller.js";
import { HexSdkDictationRuntime } from "./hex-sdk-dictation.runtime.js";
import { DictationService } from "./dictation.service.js";
import type { HexDictationRuntime } from "./hex-dictation.runtime.js";

export interface DictationModuleOptions {
  runtime?: HexDictationRuntime;
}

@Module({})
export class DictationModule {
  static forRoot(options: DictationModuleOptions = {}): DynamicModule {
    return {
      module: DictationModule,
      controllers: [DictationController],
      providers: [
        {
          provide: HEX_DICTATION_RUNTIME,
          useValue: options.runtime ?? new HexSdkDictationRuntime(),
        },
        DictationService,
      ],
      exports: [DictationService],
    };
  }
}
