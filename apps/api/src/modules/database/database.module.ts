import {
  Global,
  Inject,
  Module,
  type OnApplicationShutdown,
  type OnModuleInit,
} from "@nestjs/common";
import { createPrismaClient, type Database } from "@sld/infrastructure";
import { API_ENV, type ApiEnv } from "../../config/env";
import { HealthRegistry } from "../health/health.registry";

export const DATABASE = "DATABASE";

/**
 * Fecha o pool no shutdown e registra a verificação de readiness.
 *
 * O `SELECT 1` é o teste honesto: valida que há conexão viva com o Postgres,
 * não apenas que o objeto do cliente foi construído.
 */
class DatabaseLifecycle implements OnModuleInit, OnApplicationShutdown {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly health: HealthRegistry,
  ) {}

  onModuleInit(): void {
    this.health.register({
      name: "postgres",
      check: async () => {
        try {
          await this.db.$queryRaw`SELECT 1`;
          return "ok";
        } catch {
          return "down";
        }
      },
    });
  }

  async onApplicationShutdown(): Promise<void> {
    await this.db.$disconnect();
  }
}

@Global()
@Module({
  providers: [
    {
      provide: DATABASE,
      inject: [API_ENV],
      useFactory: (env: ApiEnv) =>
        createPrismaClient({
          connectionString: env.DATABASE_URL,
          logQueries: env.NODE_ENV === "development",
        }),
    },
    DatabaseLifecycle,
  ],
  exports: [DATABASE],
})
export class DatabaseModule {}
