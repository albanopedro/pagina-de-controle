import { Logger, Module } from "@nestjs/common";
import {
  IngestMarketplaceOrder,
  RefreshConnectionTokens,
  SyncMarketplaceProducts,
} from "@sld/application";
import {
  CredentialAwareProviderFactory,
  PrismaConnectionRepository,
  PrismaCredentialRepository,
  PrismaGoalRepository,
  PrismaSnapshotRepository,
  PrismaOrderRepository,
  PrismaProductRepository,
  PrismaTenantScope,
  RedisEventPublisher,
  RedisLock,
  RedisMetricsStore,
  TokenVault,
  type Database,
  type Redis,
} from "@sld/infrastructure";
import { Queue } from "bullmq";
import { API_ENV, type ApiEnv } from "../../config/env";
import { DATABASE } from "../database/database.module";
import { REDIS } from "../redis/redis.module";
import { IngestionWorker } from "./ingestion.worker";
import {
  CONNECTION_REPOSITORY,
  CONNECTION_WRITER,
  EVENT_PUBLISHER,
  INGEST_ORDER,
  METRICS_STORE,
  ORDER_QUEUE,
  CREDENTIAL_REPOSITORY,
  GOAL_REPOSITORY,
  ORDER_QUEUE_NAME,
  PRODUCT_REPOSITORY,
  SNAPSHOT_REPOSITORY,
  SYNC_PRODUCTS,
  PROVIDER_FACTORY,
  REFRESH_TOKENS,
  TOKEN_VAULT,
} from "./ingestion.tokens";
import { WebhookController } from "./webhook.controller";
import { WebhookEventsController } from "./webhook-events.controller";

/**
 * Credenciais da plataforma, vindas do ambiente.
 *
 * Servem de fallback: valem para toda empresa que não cadastrou aplicação
 * própria. Ausentes, o canal simplesmente não fica disponível — e a tela de
 * integrações explica que falta credencial, em vez de oferecer um botão quebrado.
 */
function platformCredentials(env: ApiEnv, logger: Logger) {
  if (!env.ML_CLIENT_ID || !env.ML_CLIENT_SECRET) {
    logger.log("Mercado Livre sem credencial da plataforma: cada empresa cadastra a sua");
    return {};
  }

  logger.log("Mercado Livre disponível com a credencial da plataforma");
  return {
    MERCADO_LIVRE: { clientId: env.ML_CLIENT_ID, clientSecret: env.ML_CLIENT_SECRET },
  };
}

/**
 * Raiz de composição da ingestão.
 *
 * É aqui — e só aqui — que as interfaces da camada de aplicação encontram suas
 * implementações concretas. O caso de uso continua sem saber que existe Prisma,
 * Redis ou BullMQ.
 */
@Module({
  controllers: [WebhookController, WebhookEventsController],
  providers: [
    {
      provide: PROVIDER_FACTORY,
      inject: [API_ENV, CREDENTIAL_REPOSITORY],
      useFactory: (env: ApiEnv, credentials: PrismaCredentialRepository) =>
        new CredentialAwareProviderFactory({
          credentials,
          fallback: platformCredentials(env, new Logger("ProviderFactory")),
          // Precisa bater exatamente com o que está cadastrado no marketplace.
          callbackUrl: (marketplaceId) =>
            `${env.APP_URL}/api/oauth/${marketplaceId.toLowerCase().replace(/_/g, "-")}/callback`,
        }),
    },
    {
      provide: CREDENTIAL_REPOSITORY,
      inject: [DATABASE, TOKEN_VAULT],
      useFactory: (db: Database, vault: TokenVault) => new PrismaCredentialRepository(db, vault),
    },
    {
      provide: TOKEN_VAULT,
      inject: [API_ENV],
      useFactory: (env: ApiEnv) =>
        new TokenVault({
          keys: {
            ...env.ENCRYPTION_KEYS_PREVIOUS,
            [env.ENCRYPTION_KEY_VERSION]: env.ENCRYPTION_KEY,
          },
          currentVersion: env.ENCRYPTION_KEY_VERSION,
        }),
    },
    {
      provide: CONNECTION_REPOSITORY,
      inject: [DATABASE, TOKEN_VAULT],
      useFactory: (db: Database, vault: TokenVault) => new PrismaConnectionRepository(db, vault),
    },
    // Mesma instância sob dois tokens: leitura e escrita são interfaces
    // distintas por intenção, não por implementação.
    { provide: CONNECTION_WRITER, useExisting: CONNECTION_REPOSITORY },
    {
      provide: GOAL_REPOSITORY,
      inject: [DATABASE],
      useFactory: (db: Database) => new PrismaGoalRepository(db),
    },
    {
      provide: SNAPSHOT_REPOSITORY,
      inject: [DATABASE],
      useFactory: (db: Database) => new PrismaSnapshotRepository(db),
    },
    {
      provide: METRICS_STORE,
      inject: [REDIS],
      useFactory: (redis: Redis) => new RedisMetricsStore(redis),
    },
    {
      provide: EVENT_PUBLISHER,
      inject: [REDIS],
      useFactory: (redis: Redis) => new RedisEventPublisher(redis),
    },
    {
      provide: ORDER_QUEUE,
      inject: [REDIS],
      useFactory: (redis: Redis) =>
        new Queue(ORDER_QUEUE_NAME, {
          connection: redis,
          defaultJobOptions: {
            // Cinco tentativas com espera crescente: instabilidade da API do
            // marketplace é passageira, e desistir na primeira perde venda.
            attempts: 5,
            backoff: { type: "exponential", delay: 1_000 },
            removeOnComplete: 1_000,
            removeOnFail: 5_000,
          },
        }),
    },
    {
      provide: INGEST_ORDER,
      inject: [CONNECTION_REPOSITORY, PROVIDER_FACTORY, DATABASE, METRICS_STORE, EVENT_PUBLISHER],
      useFactory: (
        connections: PrismaConnectionRepository,
        providers: CredentialAwareProviderFactory,
        db: Database,
        metrics: RedisMetricsStore,
        events: RedisEventPublisher,
      ) =>
        new IngestMarketplaceOrder({
          connections,
          providers,
          orders: new PrismaOrderRepository(db),
          tenants: new PrismaTenantScope(),
          metrics,
          events,
        }),
    },
    {
      provide: PRODUCT_REPOSITORY,
      inject: [DATABASE],
      useFactory: (db: Database) => new PrismaProductRepository(db),
    },
    {
      provide: SYNC_PRODUCTS,
      inject: [CONNECTION_REPOSITORY, PROVIDER_FACTORY, PRODUCT_REPOSITORY],
      useFactory: (
        connections: PrismaConnectionRepository,
        providers: CredentialAwareProviderFactory,
        products: PrismaProductRepository,
      ) =>
        new SyncMarketplaceProducts({
          connections,
          providers,
          products,
          tenants: new PrismaTenantScope(),
        }),
    },
    {
      provide: REFRESH_TOKENS,
      inject: [CONNECTION_WRITER, PROVIDER_FACTORY, REDIS],
      useFactory: (
        connections: PrismaConnectionRepository,
        providers: CredentialAwareProviderFactory,
        redis: Redis,
      ) => new RefreshConnectionTokens(connections, providers, new RedisLock(redis)),
    },
    IngestionWorker,
  ],
  exports: [
    METRICS_STORE,
    INGEST_ORDER,
    ORDER_QUEUE,
    PROVIDER_FACTORY,
    CONNECTION_REPOSITORY,
    CONNECTION_WRITER,
    REFRESH_TOKENS,
    TOKEN_VAULT,
    GOAL_REPOSITORY,
    SNAPSHOT_REPOSITORY,
    PRODUCT_REPOSITORY,
    SYNC_PRODUCTS,
    CREDENTIAL_REPOSITORY,
  ],
})
export class IngestionModule {}
