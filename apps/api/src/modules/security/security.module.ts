import { Global, Module } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";
import { RedisRateLimiter, type Redis } from "@sld/infrastructure";
import { REDIS } from "../redis/redis.module";
import { RateLimitGuard, RATE_LIMITER } from "./rate-limit.guard";

/**
 * O guard é global. O recorte padrão é por IP; `scope: "tenant"` recorta na
 * empresa da instalação, que o guard resolve do banco via `CURRENT_COMPANY`.
 */
@Global()
@Module({
  providers: [
    {
      provide: RATE_LIMITER,
      inject: [REDIS],
      useFactory: (redis: Redis) => new RedisRateLimiter(redis),
    },
    { provide: APP_GUARD, useClass: RateLimitGuard },
  ],
  exports: [RATE_LIMITER],
})
export class SecurityModule {}
