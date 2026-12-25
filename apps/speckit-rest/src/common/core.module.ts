import path from "node:path";
import { Global, Module } from "@nestjs/common";
import { APP_FILTER, APP_INTERCEPTOR, APP_PIPE } from "@nestjs/core";
import { ApiExceptionFilter } from "./api-exception.filter.js";
import { APP_CONFIG_KEY, type Config } from "./config.js";
import { HttpResponseInterceptor } from "./http-response.js";
import { KeyedMutex } from "./mutex.js";
import { ApiValidationPipe } from "./zod-validation.pipe.js";
import { JobStore } from "../modules/jobs/job-store.service.js";

@Global()
@Module({
  providers: [
    KeyedMutex,
    {
      provide: JobStore,
      useFactory: (config: Config) =>
        new JobStore(
          config.maxJobs,
          1024 * 1024,
          config.stateDir ? path.join(config.stateDir, "jobs.json") : undefined,
        ),
      inject: [APP_CONFIG_KEY],
    },
    {
      provide: APP_PIPE,
      useClass: ApiValidationPipe,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: HttpResponseInterceptor,
    },
    {
      provide: APP_FILTER,
      useClass: ApiExceptionFilter,
    },
  ],
  exports: [KeyedMutex, JobStore],
})
export class CoreModule {}
