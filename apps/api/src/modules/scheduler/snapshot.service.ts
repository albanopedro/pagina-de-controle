import { Inject, Injectable, Logger } from "@nestjs/common";
import { Cron, CronExpression } from "@nestjs/schedule";
import type { MetricsStore, SnapshotRepository, SyncMarketplaceProducts } from "@sld/application";
import { dayKey } from "@sld/domain";
import { METRICS_STORE, SNAPSHOT_REPOSITORY, SYNC_PRODUCTS } from "../ingestion/ingestion.tokens";
import {
  Prisma,
  RedisLock,
  runWithoutTenant,
  type Database,
  type Redis,
} from "@sld/infrastructure";
import { DATABASE } from "../database/database.module";
import { REDIS } from "../redis/redis.module";

const DAY_MS = 24 * 60 * 60 * 1000;

/** Divergência a partir da qual vale registrar aviso, em centavos. */
const DIVERGENCE_THRESHOLD_CENTS = 1;

/**
 * Cada trabalho agendado roda uma vez por ciclo, não uma vez por réplica.
 *
 * Sem lock, N réplicas da API executam a mesma varredura ao mesmo tempo: a
 * reconciliação relê todos os pedidos do dia de todas as empresas, então o
 * custo era multiplicado por réplica sem nenhum ganho. O TTL é generoso porque
 * o trabalho é longo; se a réplica morrer no meio, o ciclo seguinte retoma.
 */
const JOB_LOCK_TTL_MS = 10 * 60 * 1000;

/**
 * Por quanto tempo o corpo de um webhook continua guardado.
 *
 * `WebhookEvent` é, junto de `Order`, a tabela que cresce mais rápido — e o
 * `payload` é quase todo o peso dela. Noventa dias é o que a arquitetura
 * previu: cobre com folga qualquer investigação e qualquer reprocessamento
 * plausível, porque o marketplace já não reenviaria algo tão antigo.
 *
 * A linha **não** é apagada, só o corpo. O histórico de o que chegou, quando e
 * com qual desfecho é o que torna a tabela auditoria; perdê-lo para economizar
 * espaço trocaria a parte barata pela parte que importa.
 */
const PAYLOAD_RETENTION_DAYS = 90;

/** Teto por passagem: expurgo não pode virar uma transação gigante. */
const PURGE_BATCH = 1_000;

/**
 * Materialização e reconciliação das métricas.
 *
 * Dois trabalhos com propósitos diferentes:
 *
 * - **Snapshot** fecha o dia anterior. É o que dá histórico além dos oito dias
 *   que o Redis retém, e é a base de todo comparativo.
 * - **Reconciliação** recalcula o dia corrente a partir do Postgres e compara
 *   com o Redis. O Redis é cache: pode ser perdido, pode ter perdido um evento
 *   numa queda de rede. Sem esta verificação, a divergência só apareceria
 *   quando alguém conferisse na mão.
 */
@Injectable()
export class SnapshotService {
  private readonly logger = new Logger(SnapshotService.name);

  constructor(
    @Inject(SNAPSHOT_REPOSITORY) private readonly snapshots: SnapshotRepository,
    @Inject(METRICS_STORE) private readonly metrics: MetricsStore,
    @Inject(SYNC_PRODUCTS) private readonly syncProducts: SyncMarketplaceProducts,
    @Inject(DATABASE) private readonly db: Database,
    @Inject(REDIS) redis: Redis,
  ) {
    this.lock = new RedisLock(redis);
  }

  private readonly lock: RedisLock;

  /**
   * Catálogo a cada seis horas.
   *
   * Estoque muda mais devagar que venda, e a API do marketplace cobra cota por
   * chamada — sincronizar de hora em hora gastaria a cota sem melhorar o alerta
   * de esgotado de forma perceptível.
   */
  @Cron(CronExpression.EVERY_6_HOURS)
  async syncCatalogs(): Promise<void> {
    await this.lock.runExclusive("job:sync-catalogs", JOB_LOCK_TTL_MS, async () =>
      this.runSyncCatalogs(),
    );
  }

  private async runSyncCatalogs(): Promise<void> {
    const connections = await runWithoutTenant(async () =>
      this.db.marketplaceConnection.findMany({
        where: { status: "ACTIVE" },
        select: { id: true },
      }),
    );

    for (const connection of connections) {
      try {
        const result = await this.syncProducts.execute({ connectionId: connection.id });
        if (result.created + result.updated > 0) {
          this.logger.log(
            `catálogo ${connection.id}: ${result.created} novos, ${result.updated} atualizados`,
          );
        }
      } catch (error) {
        this.logger.error(`sincronização de ${connection.id} falhou: ${String(error)}`);
      }
    }
  }

  /**
   * Descarta o corpo dos webhooks antigos.
   *
   * Roda de madrugada, junto do fechamento do dia, porque é quando a base está
   * ociosa — e em lote, porque um `updateMany` sobre meses de acúmulo seria uma
   * transação longa segurando linhas que o webhook ao vivo precisa escrever.
   */
  @Cron(CronExpression.EVERY_DAY_AT_4AM)
  async purgeWebhookPayloads(): Promise<void> {
    await this.lock.runExclusive("job:purge-webhook-payloads", JOB_LOCK_TTL_MS, async () =>
      this.runPurgeWebhookPayloads(),
    );
  }

  private async runPurgeWebhookPayloads(): Promise<void> {
    const cutoff = new Date(Date.now() - PAYLOAD_RETENTION_DAYS * DAY_MS);
    let purged = 0;

    try {
      for (;;) {
        const stale = await runWithoutTenant(async () =>
          this.db.webhookEvent.findMany({
            where: { receivedAt: { lt: cutoff }, payload: { not: Prisma.DbNull } },
            select: { id: true },
            take: PURGE_BATCH,
          }),
        );

        if (stale.length === 0) break;

        await runWithoutTenant(async () =>
          this.db.webhookEvent.updateMany({
            where: { id: { in: stale.map((event) => event.id) } },
            // A linha permanece: o que chegou, quando e com qual desfecho é
            // auditoria. Só o corpo sai.
            data: { payload: Prisma.DbNull },
          }),
        );

        purged += stale.length;
        if (stale.length < PURGE_BATCH) break;
      }

      if (purged > 0) {
        this.logger.log(
          `expurgo de webhooks: ${purged} corpo(s) com mais de ${PAYLOAD_RETENTION_DAYS} dias`,
        );
      }
    } catch (error) {
      this.logger.error(`expurgo de webhooks falhou: ${String(error)}`);
    }
  }

  /**
   * 03:00 UTC — meia-noite em São Paulo, com folga para vendas atrasadas.
   *
   * Fecha o dia anterior *de cada empresa no fuso dela*, não um dia global: uma
   * empresa em Manaus fecha uma hora depois, e usar o dia do servidor cortaria
   * o faturamento no meio.
   */
  @Cron(CronExpression.EVERY_DAY_AT_3AM)
  async buildYesterday(): Promise<void> {
    await this.lock.runExclusive("job:build-yesterday", JOB_LOCK_TTL_MS, async () =>
      this.runBuildYesterday(),
    );
  }

  private async runBuildYesterday(): Promise<void> {
    const companies = await this.snapshots.companiesToSnapshot();
    if (companies.length === 0) return;

    for (const { companyId, timeZone } of companies) {
      const yesterday = dayKey(new Date(Date.now() - DAY_MS), timeZone);

      try {
        const metrics = await this.snapshots.rebuild(companyId, yesterday, timeZone);
        this.logger.log(
          `snapshot ${companyId} ${yesterday}: ${metrics.orders} pedidos, ${metrics.revenueCents} centavos`,
        );
      } catch (error) {
        this.logger.error(`snapshot ${companyId} ${yesterday} falhou: ${String(error)}`);
      }
    }
  }

  /**
   * De hora em hora, confere o dia corrente.
   *
   * O Postgres é a fonte da verdade; divergência significa evento perdido ou
   * Redis reiniciado.
   *
   * **Divergência e perda não são a mesma coisa**, e por muito tempo foram
   * tratadas assim. Reescrever o cache por causa de alguns centavos de deriva
   * significaria sobrescrever contadores enquanto vendas chegam, e para isso o
   * aviso continua bastando. Mas quando o cache está **zerado** e o banco tem
   * venda, não há contador a preservar — há uma TV mostrando R$ 0,00 num dia em
   * que se vendeu, até o fechamento das 3h, sem nada na tela indicando erro.
   * Esse caso reescreve.
   */
  @Cron(CronExpression.EVERY_HOUR)
  async reconcileToday(): Promise<void> {
    await this.lock.runExclusive("job:reconcile-today", JOB_LOCK_TTL_MS, async () =>
      this.runReconcileToday(),
    );
  }

  private async runReconcileToday(): Promise<void> {
    const companies = await this.snapshots.companiesToSnapshot();

    for (const { companyId, timeZone } of companies) {
      const today = dayKey(new Date(), timeZone);

      try {
        const cached = await this.metrics.read({ companyId, date: today });
        // Grava o snapshot parcial do dia corrente de propósito: se o processo
        // cair antes das 3h, o dia não fica sem histórico. O job noturno
        // reescreve com o dia fechado.
        const truth = await this.snapshots.rebuild(companyId, today, timeZone);

        const drift = Math.abs(truth.revenueCents - cached.revenueCents);
        if (drift < DIVERGENCE_THRESHOLD_CENTS) continue;

        /**
         * Reescreve só o cache **totalmente** perdido, não o defasado.
         *
         * A ingestão grava no Postgres **antes** de aplicar no Redis
         * (`IngestMarketplaceOrder`), então existe uma janela em que o `rebuild`
         * acima já enxerga uma venda que o cache ainda vai somar. Sobrescrever
         * nessa janela contaria a venda duas vezes — e num painel de vendas,
         * número inflado é pior que número velho, porque ninguém desconfia dele.
         *
         * Com o cache zerado o cálculo é outro: o risco é uma venda contada
         * duas vezes contra a tela mostrar R$ 0,00 o dia inteiro. Vale trocar.
         * Perda parcial continua só avisando, e o fechamento das 3h corrige o
         * histórico de qualquer forma.
         */
        if (cached.orders === 0 && cached.revenueCents === 0 && truth.orders > 0) {
          // Reconfere imediatamente antes de escrever. O `rebuild` é uma
          // agregação sobre o dia e leva tempo; uma venda que tenha entrado
          // nesse meio já está no cache, e aí o reparo deixa de ser seguro.
          // Isto estreita a janela do tempo da consulta para uma ida ao Redis.
          const agora = await this.metrics.read({ companyId, date: today });

          if (agora.orders === 0 && agora.revenueCents === 0) {
            await this.metrics.restore({ companyId, date: today }, truth);
            this.logger.warn(
              `cache do dia perdido em ${companyId} ${today}: reconstruído do banco ` +
                `(${truth.orders} pedido(s), ${truth.revenueCents} centavos)`,
            );
            continue;
          }
        }

        this.logger.warn(
          `divergência em ${companyId} ${today}: banco ${truth.revenueCents}, cache ${cached.revenueCents} (${drift} centavos)`,
        );
      } catch (error) {
        this.logger.error(`reconciliação de ${companyId} falhou: ${String(error)}`);
      }
    }
  }
}
