import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationShutdown,
  type OnModuleInit,
} from "@nestjs/common";
import type { IngestMarketplaceOrder } from "@sld/application";
import {
  runWithoutTenant,
  runWithTrace,
  type Database,
  type Redis,
  type ServiceMetrics,
} from "@sld/infrastructure";
import { Worker, type Job } from "bullmq";
import { ingestJobSchema, type IngestJob } from "./ingestion.job";
import { SERVICE_METRICS } from "../observability/observability.tokens";
import { INGEST_ORDER, ORDER_QUEUE_NAME } from "./ingestion.tokens";
import { REDIS } from "../redis/redis.module";
import { DATABASE } from "../database/database.module";

/**
 * Consome a fila de ingestão.
 *
 * Concorrência modesta de propósito: o gargalo real não é o nosso banco, é a
 * cota da API do marketplace. Disparar 50 buscas em paralelo só antecipa o
 * bloqueio por rate limit.
 */
const CONCURRENCY = 5;

@Injectable()
export class IngestionWorker implements OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger(IngestionWorker.name);
  private worker?: Worker;

  constructor(
    @Inject(INGEST_ORDER) private readonly ingest: IngestMarketplaceOrder,
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(DATABASE) private readonly db: Database,
    @Inject(SERVICE_METRICS) private readonly metrics: ServiceMetrics,
  ) {}

  onModuleInit(): void {
    this.worker = new Worker(ORDER_QUEUE_NAME, async (job) => this.process(job), {
      connection: this.redis,
      concurrency: CONCURRENCY,
    });

    this.worker.on("failed", (job, error) => {
      this.logger.error(`job ${job?.id} falhou: ${error.message}`);

      // Só conta quando esgotou as tentativas: contar cada retry inflaria a
      // métrica e faria uma instabilidade passageira parecer incidente.
      if (job && job.attemptsMade >= (job.opts.attempts ?? 1)) {
        this.metrics.jobsFailed.inc({ queue: ORDER_QUEUE_NAME });
      }

      void this.markFailed(job, error);
    });

    this.logger.log(`worker de ingestão ativo (concorrência ${CONCURRENCY})`);
  }

  async onApplicationShutdown(): Promise<void> {
    // Fecha esperando os jobs em voo: derrubar no meio deixaria pedido pela metade.
    await this.worker?.close();
  }

  private async process(job: Job): Promise<void> {
    const input = ingestJobSchema.parse(job.data);

    // Retoma o rastreio do webhook que originou o job: sem isto, o log do
    // worker seria um evento solto, impossível de ligar à notificação.
    return runWithTrace(
      { ...(input.traceId ? { traceId: input.traceId } : {}), source: "job" },
      () => this.handle(input),
    );
  }

  private async handle(input: IngestJob): Promise<void> {
    const result = await this.ingest.execute({
      kind: "reference",
      connectionId: input.connectionId,
      ref: { kind: "order", externalId: input.externalOrderId },
    });

    if (input.webhookEventId) {
      await this.markProcessed(input.webhookEventId);
    }

    this.metrics.ordersIngested.inc({
      marketplace: result.marketplaceId,
      result: result.created ? "criado" : "atualizado",
    });

    // Do recebimento do webhook até aqui — o tempo que o usuário percebe, não
    // o do processamento isolado.
    if (input.receivedAt) {
      this.metrics.ingestionDuration.observe(
        { marketplace: result.marketplaceId },
        (Date.now() - input.receivedAt) / 1000,
      );
    }

    this.logger.debug(
      `pedido ${input.externalOrderId} ${result.created ? "criado" : "atualizado"} · ` +
        `faturamento do dia ${result.metrics.revenueCents}`,
    );
  }

  private async markProcessed(webhookEventId: string): Promise<void> {
    await runWithoutTenant(async () =>
      this.db.webhookEvent.update({
        where: { id: webhookEventId },
        data: { status: "PROCESSED", processedAt: new Date() },
      }),
    );
  }

  private async markFailed(job: Job | undefined, error: Error): Promise<void> {
    const webhookEventId = (job?.data as { webhookEventId?: string } | undefined)?.webhookEventId;
    if (!webhookEventId) return;

    try {
      await runWithoutTenant(async () =>
        this.db.webhookEvent.update({
          where: { id: webhookEventId },
          data: {
            status: "FAILED",
            attempts: job?.attemptsMade ?? 0,
            error: error.message.slice(0, 1_000),
          },
        }),
      );
    } catch {
      // Registrar a falha é melhor-esforço: não pode derrubar o worker.
    }
  }
}
