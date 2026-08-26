import { Inject, Injectable, Logger } from "@nestjs/common";
import type { IngestMarketplaceOrder, ProviderFactory } from "@sld/application";
import { RedisLock, type PrismaConnectionRepository, type Redis } from "@sld/infrastructure";
import { CONNECTION_WRITER, INGEST_ORDER, PROVIDER_FACTORY } from "../ingestion/ingestion.tokens";
import { REDIS } from "../redis/redis.module";
import { ConnectionReader } from "./connection.reader";
import { connectionLockKey, ORDER_HISTORY_HORIZON_DAYS, pageOrders } from "./order-paging";

/** Teto de páginas por execução, para uma conta grande não prender o processo. */
const MAX_PAGES = 40;

/** TTL do lock por conexão. Generoso: uma conta grande leva minutos. */
const BACKFILL_LOCK_TTL_MS = 30 * 60 * 1000;

/**
 * Traz o histórico recente ao conectar uma conta.
 *
 * Sem isto, a dashboard começa vazia e só ganha sentido no dia seguinte — o
 * vendedor conecta, não vê nada e conclui que a integração não funcionou.
 *
 * Roda em segundo plano e passa pelo mesmo caso de uso da ingestão ao vivo, com
 * a mesma idempotência: um pedido que chegar por webhook durante o backfill não
 * vira duplicata.
 *
 * É retomável: o cursor é persistido a cada página, então um processo que cair
 * no meio recomeça de onde parou no próximo disparo, em vez de reimportar os
 * 30 dias. Um lock por conexão evita dois backfills da mesma conta correndo em
 * paralelo.
 */
@Injectable()
export class BackfillService {
  private readonly logger = new Logger(BackfillService.name);

  private readonly lock: RedisLock;

  constructor(
    @Inject(INGEST_ORDER) private readonly ingest: IngestMarketplaceOrder,
    @Inject(PROVIDER_FACTORY) private readonly providers: ProviderFactory,
    @Inject(CONNECTION_WRITER) private readonly connections: PrismaConnectionRepository,
    private readonly reader: ConnectionReader,
    @Inject(REDIS) redis: Redis,
  ) {
    this.lock = new RedisLock(redis);
  }

  /** Dispara sem esperar: quem chama é um redirect de navegador. */
  schedule(connectionId: string): void {
    void this.run(connectionId).catch((error: unknown) => {
      this.logger.error(`backfill de ${connectionId} falhou: ${String(error)}`);
    });
  }

  async run(connectionId: string): Promise<{ imported: number }> {
    const imported = await this.lock.runExclusive(
      connectionLockKey(connectionId),
      BACKFILL_LOCK_TTL_MS,
      () => this.ingestBacklog(connectionId),
    );

    return { imported: imported ?? 0 };
  }

  private async ingestBacklog(connectionId: string): Promise<number> {
    const connection = await this.reader.findById(connectionId);
    if (!connection) return 0;

    const provider = await this.providers.forCompany(
      connection.companyId,
      connection.marketplaceId,
    );
    if (!provider) return 0;

    const since = new Date(Date.now() - ORDER_HISTORY_HORIZON_DAYS * 24 * 60 * 60 * 1000);

    const imported = await pageOrders({
      connectionId,
      connection,
      provider,
      ingest: this.ingest,
      since,
      maxPages: MAX_PAGES,
      // Retoma do cursor persistido por um run anterior interrompido — é o que
      // torna o backfill retomável em vez de sempre recomeçar do zero.
      initialCursor: connection.cursor,
      // Persiste página a página: se o processo cair aqui, o próximo run retoma
      // deste ponto em vez de reimportar o que já passou. Reimportar seria
      // idempotente, mas caro — 30 dias de uma conta movimentada.
      onPage: (cursor) => this.connections.saveCursor(connectionId, cursor),
    });

    await this.connections.saveCursor(connectionId, null);
    this.logger.log(`backfill de ${connectionId}: ${imported} pedido(s)`);

    return imported;
  }
}
