import { Module } from "@nestjs/common";
import { ScheduleModule } from "@nestjs/schedule";
import { currentTrace } from "@sld/infrastructure";
import { LoggerModule } from "nestjs-pino";
import { API_ENV, type ApiEnv } from "./config/env";
import { EnvModule } from "./config/env.module";
import { AuditModule } from "./modules/audit/audit.module";
import { TenantModule } from "./modules/tenant/tenant.module";
import { DatabaseModule } from "./modules/database/database.module";
import { HealthModule } from "./modules/health/health.module";
import { ObservabilityModule } from "./modules/observability/observability.module";
import { IngestionModule } from "./modules/ingestion/ingestion.module";
import { CatalogModule } from "./modules/catalog/catalog.module";
import { ConnectionsModule } from "./modules/connections/connections.module";
import { GoalsModule } from "./modules/goals/goals.module";
import { OAuthModule } from "./modules/oauth/oauth.module";
import { RealtimeModule } from "./modules/realtime/realtime.module";
import { SchedulerModule } from "./modules/scheduler/scheduler.module";
import { SecurityModule } from "./modules/security/security.module";
import { SettingsModule } from "./modules/settings/settings.module";
import { RedisModule } from "./modules/redis/redis.module";

@Module({
  imports: [
    EnvModule,
    LoggerModule.forRootAsync({
      imports: [EnvModule],
      inject: [API_ENV],
      useFactory: (env: ApiEnv) => ({
        pinoHttp: {
          level: env.LOG_LEVEL,
          // Em desenvolvimento, legibilidade vence formato de máquina.
          transport: env.NODE_ENV === "development" ? { target: "pino-pretty" } : undefined,
          autoLogging: { ignore: (req) => req.url?.startsWith("/health") === true },
          // Todo log de uma requisição sai com o mesmo identificador, e o do
          // worker também — porque ele viaja dentro do job.
          mixin: () => {
            const trace = currentTrace();
            return trace ? { traceId: trace.traceId, source: trace.source } : {};
          },
          /**
           * Rede de proteção, não a defesa principal.
           *
           * A defesa é nenhum log receber objeto: todo `logger.*` daqui passa
           * ID e `String(error)`, nunca a conexão ou a credencial inteira. Esta
           * lista existe para o dia em que alguém logar o objeto por descuido —
           * e `logs/painel.log` fica em disco, rotacionando a cada 5 MB.
           *
           * `refreshToken` e `clientSecret` faltavam. O do Mercado Livre é de
           * uso único, mas continua sendo credencial; o `clientSecret` é a
           * credencial da aplicação, que nem por rota o produto devolve.
           *
           * Os dois níveis (`*.x` e `*.*.x`) são necessários: o curinga do pino
           * casa **um** nível, então `*.accessToken` sozinho não alcança um
           * `{ connection: { tokens: { accessToken } } }`.
           */
          redact: {
            paths: [
              "req.headers.authorization",
              "req.headers.cookie",
              "*.accessToken",
              "*.*.accessToken",
              "*.refreshToken",
              "*.*.refreshToken",
              "*.clientSecret",
              "*.*.clientSecret",
            ],
            remove: true,
          },
          /**
           * Só o que se usa para diagnosticar: método, caminho e código.
           *
           * O padrão do pino-http grava o conjunto inteiro de cabeçalhos de ida
           * **e** de volta — a CSP sozinha passa de 400 bytes por requisição. O
           * atalho rotaciona `logs/painel.log` em 5 MB, então esse ruído engole
           * exatamente a evidência que se vai procurar depois de uma queda.
           */
          serializers: {
            req: (req: { method?: string; url?: string }) => ({
              method: req.method,
              url: req.url,
            }),
            res: (res: { statusCode?: number }) => ({ statusCode: res.statusCode }),
          },
        },
      }),
    }),
    ScheduleModule.forRoot(),
    RedisModule,
    ObservabilityModule,
    HealthModule,
    DatabaseModule,
    AuditModule,

    TenantModule,
    SecurityModule,

    IngestionModule,
    RealtimeModule,
    SchedulerModule,
    SettingsModule,
    OAuthModule,
    ConnectionsModule,
    CatalogModule,
    GoalsModule,
  ],
})
export class AppModule {}
