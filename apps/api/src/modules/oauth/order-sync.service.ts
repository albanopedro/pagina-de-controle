import { Inject, Injectable, Logger } from "@nestjs/common";
import { Interval } from "@nestjs/schedule";
import type { IngestMarketplaceOrder, ProviderFactory } from "@sld/application";
import { RedisLock, type PrismaConnectionRepository, type Redis } from "@sld/infrastructure";
import { CONNECTION_WRITER, INGEST_ORDER, PROVIDER_FACTORY } from "../ingestion/ingestion.tokens";
import { REDIS } from "../redis/redis.module";
import { ConnectionReader } from "./connection.reader";
import { connectionLockKey, ORDER_HISTORY_HORIZON_DAYS, pageOrders } from "./order-paging";

/**
 * De quanto em quanto tempo perguntar ao marketplace o que mudou.
 *
 * Um minuto é o compromisso entre a TV parecer viva e não martelar a API do
 * canal. O webhook, quando existe e alcança esta máquina, continua entregando
 * em segundos — isto é a rede de segurança, não a substituição dele.
 */
const EVERY_MINUTE = 60 * 1000;

/**
 * Sobreposição da janela consultada.
 *
 * A marca d'água é a hora da última sincronização, mas relógios divergem e o
 * marketplace pode registrar a atualização com atraso. Pedir alguns minutos a
 * mais custa uma resposta maior e evita o pior caso, que é um pedido cair
 * exatamente na borda e não ser visto por ninguém. Reprocessar é inofensivo: o
 * repositório faz upsert por `(connectionId, externalId)`.
 */
const OVERLAP_MS = 10 * 60 * 1000;

/**
 * Teto de quanto voltar no tempo numa passagem.
 *
 * Depois de dias com a máquina desligada, a marca d'água fica muito para trás e
 * a varredura viraria um backfill inteiro no meio do expediente. Mesmo
 * horizonte do backfill inicial (`ORDER_HISTORY_HORIZON_DAYS`), e o teto de
 * páginas abaixo limita o trabalho de cada passagem.
 */
const MAX_LOOKBACK_MS = ORDER_HISTORY_HORIZON_DAYS * 24 * 60 * 60 * 1000;

/** Teto de páginas por passagem, para uma conta grande não prender o processo. */
const MAX_PAGES = 20;

/**
 * De que instante pedir "o que mudou desde".
 *
 * Função à parte, e exportada, porque é a conta que decide se um pedido é visto
 * ou perdido — e as duas pontas erram de formas opostas: sem sobreposição, um
 * pedido na borda da janela não é visto por passagem nenhuma; sem teto, a
 * primeira passagem depois de uma semana desligado vira um backfill inteiro no
 * meio do expediente.
 */
export function syncWindowStart(lastSyncAt: Date, now: Date = new Date()): Date {
  const comSobreposicao = lastSyncAt.getTime() - OVERLAP_MS;
  const tetoDeRetrocesso = now.getTime() - MAX_LOOKBACK_MS;

  // Nunca no futuro. Uma marca d'água adiantada — relógio dessincronizado, ou
  // um `lastSyncAt` gravado por uma máquina com hora errada — faria a consulta
  // pedir "o que mudou depois de amanhã", que não devolve pedido nenhum. A
  // tela congelaria sem erro em lugar nenhum, que é exatamente o defeito que
  // esta varredura existe para evitar.
  return new Date(Math.min(Math.max(comSobreposicao, tetoDeRetrocesso), now.getTime()));
}

/** TTL do lock por conexão. Uma passagem normal leva segundos. */
const SYNC_LOCK_TTL_MS = 10 * 60 * 1000;

/**
 * Varredura periódica de pedidos.
 *
 * **Existe porque o webhook não é alcançável nesta instalação.** O painel roda
 * numa máquina doméstica, escutando em `127.0.0.1` — o Mercado Livre não tem
 * como entregar notificação ali. Sem esta varredura, conectar uma conta real
 * traria os 30 dias do backfill e depois a tela congelaria para sempre, sem
 * nenhum sinal de que parou.
 *
 * Não substitui o webhook: onde ele chega, continua sendo o caminho rápido.
 * Aqui é o caminho que funciona **sem abrir porta nenhuma** — nada de
 * redirecionamento no roteador, nada de túnel, nada de entrada. É também a
 * reconciliação de um evento perdido, que é o papel que `capabilities.polling`
 * sempre descreveu.
 *
 * Passa pelo mesmo caso de uso da ingestão ao vivo, então idempotência,
 * métricas e socket valem igual: uma venda encontrada aqui acende a TV do mesmo
 * jeito que uma que tivesse chegado por webhook.
 */
@Injectable()
export class OrderSyncService {
  private readonly logger = new Logger(OrderSyncService.name);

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

  @Interval(EVERY_MINUTE)
  async tick(): Promise<void> {
    try {
      const conexoes = await this.connections.listSyncable();

      // Em paralelo, não em série: cada conexão tem seu próprio lock Redis
      // (`connectionLockKey`) e seu próprio provider sem estado compartilhado —
      // não há recurso disputado que exija esperar uma terminar antes de
      // começar a próxima. Em série, a duração da passagem seria a soma do
      // tempo de todas as contas conectadas; em paralelo, é o tempo da mais
      // lenta. `allSettled`, e não `all`: uma conexão que rejeita não pode
      // interromper a coleta das demais.
      const resultados = await Promise.allSettled(
        conexoes
          // O simulador fica de fora, como já fica na tela de Integrações.
          //
          // Ele não *consulta* vendas, ele as **inventa**: cada chamada devolve
          // de 3 a 12 pedidos com identificadores novos, então a idempotência
          // não segura nada. Varrido a cada minuto, encheria o banco com
          // milhares de vendas falsas por dia. Quem quer dado plausível usa
          // `pnpm simulate`, que existe para isso e roda quando alguém manda.
          .filter((conexao) => conexao.marketplaceId !== "FAKE")
          .map((conexao) => this.syncOne(conexao.connectionId, conexao.lastSyncAt)),
      );

      for (const resultado of resultados) {
        if (resultado.status === "rejected") {
          this.logger.error(`varredura falhou: ${String(resultado.reason)}`);
        }
      }
    } catch (error) {
      // O agendador não pode morrer: a próxima passagem tenta de novo.
      this.logger.error(`varredura de pedidos falhou: ${String(error)}`);
    }
  }

  /**
   * Sincroniza uma conexão.
   *
   * O lock é o **mesmo** do backfill, de propósito. Os dois varrem a mesma
   * conta pelo mesmo endpoint e ambos avançam cursor; deixá-los correr juntos
   * desperdiçaria chamada e embaralharia a paginação de cada um. Quem chegar
   * primeiro trabalha, o outro volta na próxima passagem.
   *
   * Conexão sem `lastSyncAt` sai **antes** de pedir o lock: uma conexão que
   * nunca sincronizou está com o backfill inicial em andamento, e o lock
   * compartilhado barraria de qualquer forma — mas só depois de pagar a
   * viagem ao Redis e o `SET NX`. Sair primeiro evita esse custo em toda
   * passagem, indefinidamente, para uma conexão cujo backfill ainda não
   * completou a primeira página.
   */
  private async syncOne(connectionId: string, lastSyncAt: Date | null): Promise<void> {
    if (!lastSyncAt) return;

    const importados = await this.lock.runExclusive(
      connectionLockKey(connectionId),
      SYNC_LOCK_TTL_MS,
      () => this.ingestSince(connectionId, lastSyncAt),
    );

    // `undefined` = o lock estava tomado. Não é erro nem trabalho: é a
    // passagem anterior (ou o backfill) ainda rodando.
    if (importados !== undefined && importados > 0) {
      this.logger.log(`varredura de ${connectionId}: ${importados} pedido(s)`);
    }
  }

  private async ingestSince(connectionId: string, lastSyncAt: Date): Promise<number> {
    const connection = await this.reader.findById(connectionId);
    if (!connection) return 0;

    const provider = await this.providers.forCompany(
      connection.companyId,
      connection.marketplaceId,
    );
    if (!provider) return 0;

    // Um canal sem varredura incremental não tem como responder "o que mudou
    // desde X". Nenhum implementado hoje está nesse caso, mas o contrato
    // permite, e chamar assim mesmo devolveria a conta inteira toda vez.
    if (!provider.capabilities.polling) return 0;

    const since = syncWindowStart(lastSyncAt);

    const importados = await pageOrders({
      connectionId,
      connection,
      provider,
      ingest: this.ingest,
      since,
      maxPages: MAX_PAGES,
      // Sem `onPage`: ao contrário do backfill, uma passagem interrompida não
      // precisa retomar de onde parou — a marca d'água cobre a próxima.
    });

    // Só depois de a passagem inteira ter dado certo. Avançar a marca d'água
    // no meio faria uma falha na segunda página esconder para sempre o que
    // estava na terceira.
    //
    // Cursor a `null`: ele é estado de paginação de uma passagem, não algo a
    // retomar — a próxima recomeça pela marca d'água. `saveCursor` é também
    // quem carimba `lastSyncAt`.
    await this.connections.saveCursor(connectionId, null);

    return importados;
  }
}
