import { Global, Module } from "@nestjs/common";
import { AuthenticationGuard, AuthenticationModule } from "@nestjs/authentication";
import { APP_GUARD } from "@nestjs/core";
import { ThrottlerModule } from "@nestjs/throttler";
import { APP_CONFIG_KEY, type Config } from "../../common/config.js";
import { ApiKeyRateLimitGuard } from "./guards/api-key-rate-limit.guard.js";
import { ReadOnlyGuard } from "./guards/read-only.guard.js";
import { OriginPerimeterMiddleware } from "./origin-perimeter.middleware.js";
import { ApiKeyAuthProvider } from "./providers/api-key.provider.js";
import { RequestSecurityService } from "./request-security.service.js";

@Global()
@Module({
  imports: [
    AuthenticationModule.forRoot({
      isGlobal: true,
      globalGuard: false,
    }),
    ThrottlerModule.forRootAsync({
      inject: [APP_CONFIG_KEY],
      useFactory: (config: Config) => ({
        throttlers: [
          {
            name: "default",
            ttl: 60_000,
            limit: config.rateLimit > 0 ? config.rateLimit : Number.MAX_SAFE_INTEGER,
          },
        ],
      }),
    }),
  ],
  providers: [
    ApiKeyAuthProvider,
    RequestSecurityService,
    OriginPerimeterMiddleware,
    { provide: APP_GUARD, useExisting: AuthenticationGuard },
    { provide: APP_GUARD, useClass: ApiKeyRateLimitGuard },
    { provide: APP_GUARD, useClass: ReadOnlyGuard },
  ],
  exports: [
    RequestSecurityService,
    OriginPerimeterMiddleware,
    AuthenticationModule,
    ThrottlerModule,
  ],
})
export class AuthModule {}
