import { Global, Inject, Module, type OnApplicationShutdown } from "@nestjs/common";
import type { SystemDesignConfig } from "../common/config.js";
import { SD_CONFIG, SD_DATABASE } from "../common/tokens.js";
import { openSdDatabase, type SdDatabase } from "./database.js";

@Global()
@Module({
  providers: [
    {
      provide: SD_DATABASE,
      inject: [SD_CONFIG],
      useFactory: (config: SystemDesignConfig): SdDatabase => openSdDatabase(config.stateDir),
    },
  ],
  exports: [SD_DATABASE],
})
export class DatabaseModule implements OnApplicationShutdown {
  constructor(@Inject(SD_DATABASE) private readonly database: SdDatabase) {}

  onApplicationShutdown(): void {
    this.database.close();
  }
}
