import { Global, Inject, Module, type OnApplicationShutdown } from "@nestjs/common";
import type { ErdConfig } from "../common/config.js";
import { ERD_CONFIG, ERD_DATABASE } from "../common/tokens.js";
import { openErdDatabase, type ErdDatabase } from "./database.js";

@Global()
@Module({
  providers: [
    {
      provide: ERD_DATABASE,
      inject: [ERD_CONFIG],
      useFactory: (config: ErdConfig): ErdDatabase => openErdDatabase(config.stateDir),
    },
  ],
  exports: [ERD_DATABASE],
})
export class DatabaseModule implements OnApplicationShutdown {
  constructor(@Inject(ERD_DATABASE) private readonly database: ErdDatabase) {}

  onApplicationShutdown(): void {
    this.database.close();
  }
}
