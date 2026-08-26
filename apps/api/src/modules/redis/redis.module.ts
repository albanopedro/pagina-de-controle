import {
  Global,
  Inject,
  Module,
  type OnApplicationShutdown,
  type OnModuleInit,
} from "@nestjs/common";
import { createRedis, type Redis } from "@sld/infrastructure";
import { API_ENV, type ApiEnv } from "../../config/env";
import { HealthRegistry } from "../health/health.registry";

/** Conexão de comandos: métricas, idempotência, filas. */
export const REDIS = "REDIS";

/**
 * Conexão dedicada a assinar canais.
 *
 * Uma conexão em modo subscriber não aceita comandos comuns — é uma restrição do
 * protocolo do Redis, não uma escolha. Separar as duas evita o erro clássico de
 * o gateway derrubar as métricas ao assinar um canal.
 */
export const REDIS_SUBSCRIBER = "REDIS_SUBSCRIBER";

class RedisLifecycle implements OnModuleInit, OnApplicationShutdown {
  constructor(
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(REDIS_SUBSCRIBER) private readonly subscriber: Redis,
    private readonly health: HealthRegistry,
  ) {}

  onModuleInit(): void {
    this.health.register({
      name: "redis",
      check: async () => {
        try {
          return (await this.redis.ping()) === "PONG" ? "ok" : "down";
        } catch {
          return "down";
        }
      },
    });
  }

  onApplicationShutdown(): void {
    this.redis.disconnect();
    this.subscriber.disconnect();
  }
}

@Global()
@Module({
  providers: [
    {
      provide: REDIS,
      inject: [API_ENV],
      useFactory: (env: ApiEnv) => createRedis({ url: env.REDIS_URL }),
    },
    {
      provide: REDIS_SUBSCRIBER,
      inject: [API_ENV],
      useFactory: (env: ApiEnv) => createRedis({ url: env.REDIS_URL }),
    },
    RedisLifecycle,
  ],
  exports: [REDIS, REDIS_SUBSCRIBER],
})
export class RedisModule {}
