import type { MetricsKey, MetricsStore } from "@sld/application";
import { emptyMetrics, type LiveMetrics, type OrderSummary } from "@sld/contracts/realtime";
import { isEmptyDelta, type MetricsDelta } from "@sld/domain";
import type { ChainableCommander } from "ioredis";
import type { Redis } from "./redis-client";

/** Oito dias: cobre "ontem" com folga até os snapshots diários da Fase 4.3. */
const TTL_SECONDS = 8 * 24 * 60 * 60;

const TOP_PRODUCTS = 10;

/** Quantas vendas a lista de "últimas vendas" guarda. */
const RECENT_ORDERS = 12;

/**
 * Métricas do dia em Redis.
 *
 * Uma estrutura por eixo, cada uma escolhida pelo que precisa entregar:
 *
 *  - `totals`   HASH  faturamento, pedidos, unidades
 *  - `hourly`   HASH  faturamento por hora local (gráfico)
 *  - `buyers`   SET   compradores distintos — conjunto resolve duplicidade sozinho
 *  - `products` ZSET  ranking por unidades, ordenado pelo próprio Redis
 *  - `markets`  HASH  faturamento por canal
 *  - `marketOrders` / `marketUnits`  HASH  pedidos e unidades por canal
 *  - `recent`   ZSET  índice das últimas vendas por horário
 *  - `recentBy` HASH  a venda em si, indexada por id
 *
 * O faturamento por produto e por categoria vive em HASH separado do ZSET que
 * ordena: a ordenação é por unidades, e guardar os dois eixos no mesmo score
 * obrigaria a escolher um. Antes o campo saía zerado daqui e com valor real do
 * snapshot — o mesmo campo do mesmo contrato valendo coisas diferentes conforme
 * a origem.
 *
 * Tudo aplicado num único pipeline: uma ida ao Redis por venda.
 */
export class RedisMetricsStore implements MetricsStore {
  constructor(private readonly redis: Redis) {}

  private keys({ companyId, date }: MetricsKey) {
    const base = `m:${companyId}:${date}`;
    return {
      totals: base,
      hourly: `${base}:hourly`,
      buyers: `${base}:buyers`,
      products: `${base}:products`,
      productRevenue: `${base}:products-revenue`,
      titles: `${base}:titles`,
      categories: `${base}:categories`,
      categoryRevenue: `${base}:categories-revenue`,
      markets: `${base}:markets`,
      marketOrders: `${base}:markets-orders`,
      marketUnits: `${base}:markets-units`,
      recent: `${base}:recent`,
      recentBy: `${base}:recent-by-id`,
    };
  }

  async apply(key: MetricsKey, delta: MetricsDelta, order?: OrderSummary): Promise<LiveMetrics> {
    const k = this.keys(key);

    // Um delta vazio ainda pode trazer venda a registrar: reprocessar um pedido
    // sem mudança de status não move números, mas atualiza a linha na lista.
    if (isEmptyDelta(delta) && !order) return this.read(key);

    const pipeline = this.redis.pipeline();

    pipeline.hincrby(k.totals, "revenueCents", delta.revenueCents);
    pipeline.hincrby(k.totals, "orders", delta.orders);
    pipeline.hincrby(k.totals, "units", delta.units);
    pipeline.hincrby(k.hourly, String(delta.hour), delta.revenueCents);
    pipeline.hincrby(k.markets, delta.marketplaceId, delta.revenueCents);
    // Pedidos e unidades por canal também: comparar Mercado Livre com Shopee só
    // por receita esconde o que explica a diferença — um canal pode faturar
    // mais com menos pedidos e ticket maior.
    pipeline.hincrby(k.marketOrders, delta.marketplaceId, delta.orders);
    pipeline.hincrby(k.marketUnits, delta.marketplaceId, delta.units);

    // Comprador entra no conjunto e nunca sai: um cancelamento não desfaz o
    // fato de a pessoa ter comprado naquele dia.
    if (delta.buyerExternalId) pipeline.sadd(k.buyers, delta.buyerExternalId);

    for (const product of delta.products) {
      pipeline.zincrby(k.products, product.units, product.key);
      pipeline.hincrby(k.productRevenue, product.key, product.revenueCents);
      pipeline.hset(k.titles, product.key, product.title);
    }

    for (const category of delta.categories) {
      pipeline.zincrby(k.categories, category.units, category.name);
      pipeline.hincrby(k.categoryRevenue, category.name, category.revenueCents);
    }

    // Primeira e última venda do dia: é o que permite o tempo médio entre vendas
    // sem guardar o horário de cada uma.
    if (order && delta.orders > 0) {
      const at = new Date(order.placedAt).getTime();
      pipeline.hsetnx(k.totals, "firstSaleAt", String(at));
      pipeline.hset(k.totals, "lastSaleAt", String(at));
    }

    if (order) {
      // Índice ordenado + hash por id, em vez de uma lista.
      //
      // Uma lista obrigaria a remover a entrada antiga comparando a string
      // serializada — e a string muda justamente quando o pedido muda (um
      // cancelamento, por exemplo), fazendo a venda aparecer duas vezes na TV.
      // Com o id como chave, reprocessar sobrescreve por construção.
      pipeline.zadd(k.recent, Date.parse(order.placedAt), order.id);
      pipeline.hset(k.recentBy, order.id, JSON.stringify(order));
    }

    this.expireAll(pipeline, k);

    await pipeline.exec();
    if (order) await this.trimRecent(k.recent, k.recentBy);

    return this.read(key);
  }

  /**
   * Reescreve o dia a partir de um `LiveMetrics` recalculado do Postgres.
   *
   * Apaga antes de gravar: o gatilho é o cache perdido, então não há contador
   * concorrente a preservar, e somar sobre restos de uma perda parcial daria
   * número inflado.
   *
   * **Dois campos não voltam inteiros**, e é melhor dizer aqui do que deixar
   * alguém descobrir na tela:
   *
   * - `uniqueBuyers` é um SET no Redis e um número no contrato — não há como
   *   reconstruir quem eram. Volta como base em `totals`, e a leitura soma a
   *   base com os compradores que chegarem depois. Quem já comprou hoje e
   *   comprar de novo depois do reparo conta duas vezes. O erro é de no máximo
   *   um por comprador recorrente, contra um zero absoluto sem o reparo.
   * - `avgTimeBetweenSalesMs` depende do horário da primeira e da última venda,
   *   que o contrato não carrega. Fica sem base até a próxima venda e a tela
   *   mostra "—", que é honesto: não sabemos.
   *
   * O resto — faturamento, pedidos, unidades, gráfico por hora, recorte por
   * canal, ranking e últimas vendas — volta exato.
   */
  async restore(key: MetricsKey, metrics: LiveMetrics): Promise<void> {
    const k = this.keys(key);

    await this.redis.del(...Object.values(k));

    const pipeline = this.redis.pipeline();

    pipeline.hset(k.totals, {
      revenueCents: String(metrics.revenueCents),
      orders: String(metrics.orders),
      units: String(metrics.units),
      uniqueBuyersBase: String(metrics.uniqueBuyers),
    });

    metrics.hourlyRevenueCents.forEach((cents, hour) => {
      if (cents !== 0) pipeline.hset(k.hourly, String(hour), String(cents));
    });

    for (const [marketplaceId, canal] of Object.entries(metrics.byMarketplace)) {
      pipeline.hset(k.markets, marketplaceId, String(canal.revenueCents));
      pipeline.hset(k.marketOrders, marketplaceId, String(canal.orders));
      pipeline.hset(k.marketUnits, marketplaceId, String(canal.units));
    }

    for (const product of metrics.topProducts) {
      if (product.units > 0) pipeline.zadd(k.products, product.units, product.key);
      pipeline.hset(k.productRevenue, product.key, String(product.revenueCents));
      pipeline.hset(k.titles, product.key, product.title);
    }

    for (const category of metrics.topCategories) {
      if (category.units > 0) pipeline.zadd(k.categories, category.units, category.name);
      pipeline.hset(k.categoryRevenue, category.name, String(category.revenueCents));
    }

    for (const order of metrics.recentOrders) {
      pipeline.zadd(k.recent, Date.parse(order.placedAt), order.id);
      pipeline.hset(k.recentBy, order.id, JSON.stringify(order));
    }

    this.expireAll(pipeline, k);

    await pipeline.exec();
  }

  /** Renova o TTL de todas as chaves do dia — comum a `apply` e `restore`. */
  private expireAll(pipeline: ChainableCommander, keys: ReturnType<typeof this.keys>): void {
    for (const redisKey of Object.values(keys)) pipeline.expire(redisKey, TTL_SECONDS);
  }

  /** Descarta as vendas que saíram da janela, do índice e do hash. */
  private async trimRecent(indexKey: string, dataKey: string): Promise<void> {
    const stale = await this.redis.zrange(indexKey, 0, -(RECENT_ORDERS + 1));
    if (stale.length === 0) return;

    await this.redis
      .pipeline()
      .hdel(dataKey, ...stale)
      .zremrangebyrank(indexKey, 0, -(RECENT_ORDERS + 1))
      .exec();
  }

  async read(key: MetricsKey): Promise<LiveMetrics> {
    const k = this.keys(key);

    const [
      totals,
      hourly,
      buyers,
      markets,
      marketOrders,
      marketUnits,
      ranking,
      categories,
      recent,
    ] = await Promise.all([
      this.redis.hgetall(k.totals),
      this.redis.hgetall(k.hourly),
      this.redis.scard(k.buyers),
      this.redis.hgetall(k.markets),
      this.redis.hgetall(k.marketOrders),
      this.redis.hgetall(k.marketUnits),
      this.redis.zrevrange(k.products, 0, TOP_PRODUCTS - 1, "WITHSCORES"),
      this.redis.zrevrange(k.categories, 0, TOP_PRODUCTS - 1, "WITHSCORES"),
      this.redis.zrevrange(k.recent, 0, RECENT_ORDERS - 1),
    ]);

    const metrics = emptyMetrics(key.date);

    metrics.revenueCents = Number(totals["revenueCents"] ?? 0);
    metrics.orders = Number(totals["orders"] ?? 0);
    metrics.units = Number(totals["units"] ?? 0);
    // `uniqueBuyersBase` só existe depois de um `restore`: os compradores são um
    // SET, e o contrato guarda a contagem, não quem eram. A base cobre o que o
    // reparo não pôde reconstruir, e o conjunto conta quem chegou desde então.
    metrics.uniqueBuyers = buyers + Number(totals["uniqueBuyersBase"] ?? 0);

    for (const [hour, cents] of Object.entries(hourly)) {
      const index = Number(hour);
      if (index >= 0 && index < 24) metrics.hourlyRevenueCents[index] = Number(cents);
    }

    for (const [marketplaceId, cents] of Object.entries(markets)) {
      const revenueCents = Number(cents);
      const orders = Number(marketOrders[marketplaceId] ?? 0);
      const units = Number(marketUnits[marketplaceId] ?? 0);

      metrics.revenueByMarketplaceCents[marketplaceId] = revenueCents;
      metrics.byMarketplace[marketplaceId] = {
        revenueCents,
        orders,
        units,
        // Mesma divisão inteira do total: o ticket é exibido, não reusado em
        // nova conta.
        avgTicketCents: orders > 0 ? Math.round(revenueCents / orders) : 0,
      };
    }

    metrics.topProducts = await this.hydrateRanking(k.titles, k.productRevenue, ranking);
    metrics.topCategories = await this.hydrateCategories(k.categoryRevenue, categories);
    metrics.avgTimeBetweenSalesMs = averageInterval(totals, metrics.orders);
    metrics.recentOrders = await this.hydrateRecent(k.recentBy, recent);

    // Divisão inteira: o ticket médio é exibido, não usado em nova conta.
    metrics.avgTicketCents =
      metrics.orders > 0 ? Math.round(metrics.revenueCents / metrics.orders) : 0;

    return metrics;
  }

  private async hydrateRecent(dataKey: string, ids: string[]): Promise<OrderSummary[]> {
    if (ids.length === 0) return [];
    return parseRecent(await this.redis.hmget(dataKey, ...ids));
  }

  private async hydrateRanking(
    titlesKey: string,
    revenueKey: string,
    ranking: string[],
  ): Promise<LiveMetrics["topProducts"]> {
    const entries = parseRanking(ranking);
    if (entries.length === 0) return [];

    const keys = entries.map((entry) => entry.key);
    const [titles, revenues] = await Promise.all([
      this.redis.hmget(titlesKey, ...keys),
      this.redis.hmget(revenueKey, ...keys),
    ]);

    return entries.map((entry, index) => ({
      key: entry.key,
      title: titles[index] ?? entry.key,
      units: entry.units,
      revenueCents: Number(revenues[index] ?? 0),
    }));
  }

  private async hydrateCategories(
    revenueKey: string,
    ranking: string[],
  ): Promise<LiveMetrics["topCategories"]> {
    const entries = parseRanking(ranking);
    if (entries.length === 0) return [];

    const revenues = await this.redis.hmget(revenueKey, ...entries.map((entry) => entry.key));

    return entries.map((entry, index) => ({
      name: entry.key,
      units: entry.units,
      revenueCents: Number(revenues[index] ?? 0),
    }));
  }
}

/** Uma entrada corrompida não pode derrubar a leitura inteira das métricas. */
function parseRecent(raw: (string | null)[]): OrderSummary[] {
  const orders: OrderSummary[] = [];

  for (const entry of raw) {
    if (!entry) continue;
    try {
      orders.push(JSON.parse(entry) as OrderSummary);
    } catch {
      continue;
    }
  }

  return orders;
}

/** Pares `[membro, score]` do Redis viram entradas, descartando o que zerou. */
function parseRanking(raw: string[]): { key: string; units: number }[] {
  const entries: { key: string; units: number }[] = [];

  for (let index = 0; index < raw.length; index += 2) {
    const key = raw[index];
    const units = Number(raw[index + 1] ?? 0);
    if (key && units > 0) entries.push({ key, units });
  }

  return entries;
}

/**
 * Tempo médio entre vendas a partir de três números.
 *
 * Guardar o horário de cada venda seria mais preciso, mas cresce sem limite num
 * dia movimentado. Primeira, última e contagem dão a mesma média — que é a
 * definição do domínio: intervalo decorrido dividido pelos intervalos (n-1).
 */
function averageInterval(totals: Record<string, string>, orders: number): number | null {
  if (orders < 2) return null;

  const first = Number(totals["firstSaleAt"] ?? 0);
  const last = Number(totals["lastSaleAt"] ?? 0);
  if (!first || !last || last <= first) return null;

  return Math.round((last - first) / (orders - 1));
}
