import { Global, Module } from "@nestjs/common";
import { APP_INTERCEPTOR } from "@nestjs/core";
import { TelemetryContext } from "./telemetry-context.service.js";
import { TelemetryInterceptor } from "./telemetry.interceptor.js";
import { TelemetryMiddleware } from "./telemetry.middleware.js";
import { TelemetryService } from "./telemetry.service.js";

@Global()
@Module({
  providers: [
    TelemetryContext,
    TelemetryService,
    TelemetryMiddleware,
    {
      provide: APP_INTERCEPTOR,
      useClass: TelemetryInterceptor,
    },
  ],
  exports: [TelemetryContext, TelemetryService, TelemetryMiddleware],
})
export class TelemetryModule {}
