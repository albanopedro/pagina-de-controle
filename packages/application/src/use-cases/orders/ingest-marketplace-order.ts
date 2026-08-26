import { REALTIME_EVENT, type LiveMetrics, type OrderSummary } from "@sld/contracts/realtime";
import {
  dayKey,
  metricsDeltaFor,
  type MarketplaceId,
  type Order,
  type OrderStatus,
} from "@sld/domain";
import type {
  ConnectionRepository,
  MarketplaceConnection,
} from "../../ports/connection-repository";
import type { EventPublisher } from "../../ports/event-publisher";
import type { OrderRef } from "../../ports/marketplace-provider";
import type { MetricsStore } from "../../ports/metrics-store";
import type { IngestedOrder, OrderRepository } from "../../ports/order-repository";
import type { ProviderFactory } from "../../ports/provider-factory";
import { UnknownProviderError } from "../../ports/provider-factory";
import type { TenantScope } from "../../ports/tenant-scope";
import type { UseCase } from "../../use-case";

export class ConnectionNotFoundError extends Error {
  constructor(connectionId: string) {
    super(`Conexão não encontrada: ${connectionId}`);
    this.name = "ConnectionNotFoundError";
  }
}

export type IngestMarketplaceOrderInput =
  /** Caminho do webhook: só temos a referência, o pedido precisa ser buscado. */
  | { kind: "reference"; connectionId: string; ref: OrderRef }
  /** Caminho da varredura: o pedido já veio completo. */
  | { kind: "order"; connectionId: string; order: Order };

export type IngestMarketplaceOrderOutput = IngestedOrder & {
  companyId: string;
  marketplaceId: MarketplaceId;
  /** Métricas do dia já com esta venda aplicada. */
  metrics: LiveMetrics;
};

/**
 * Colaboradores do caso de uso.
 *
 * Objeto nomeado em vez de seis parâmetros posicionais: a ordem deixa de
 * importar, e adicionar um colaborador não reescreve toda chamada existente.
 */
export type IngestMarketplaceOrderDeps = {
  connections: ConnectionRepository;
  providers: ProviderFactory;
  orders: OrderRepository;
  tenants: TenantScope;
  metrics: MetricsStore;
  events: EventPublisher;
};

/**
 * Ponto único por onde toda venda entra no sistema.
 *
 * Webhook, backfill, reconciliação e simulador convergem aqui — é o que garante
 * que um pedido do Mercado Livre e um da Shopee cheguem ao banco pelo mesmo
 * caminho, com a mesma idempotência e as mesmas regras.
 *
 * A busca do pedido é responsabilidade deste caso de uso porque a maioria dos
 * marketplaces manda só a referência no webhook: o Mercado Livre notifica
 * `{ topic, resource }` e obriga uma chamada à API para saber o que foi vendido.
 */
export class IngestMarketplaceOrder implements UseCase<
  IngestMarketplaceOrderInput,
  IngestMarketplaceOrderOutput
> {
  private readonly connections: ConnectionRepository;
  private readonly providers: ProviderFactory;
  private readonly orders: OrderRepository;
  private readonly tenants: TenantScope;
  private readonly metrics: MetricsStore;
  private readonly events: EventPublisher;

  constructor(deps: IngestMarketplaceOrderDeps) {
    this.connections = deps.connections;
    this.providers = deps.providers;
    this.orders = deps.orders;
    this.tenants = deps.tenants;
    this.metrics = deps.metrics;
    this.events = deps.events;
  }

  async execute(input: IngestMarketplaceOrderInput): Promise<IngestMarketplaceOrderOutput> {
    const connection = await this.connections.findById(input.connectionId);
    if (!connection) throw new ConnectionNotFoundError(input.connectionId);

    const order = await this.resolveOrder(input, connection);

    // Só a partir daqui existe empresa: é o que a conexão acabou de revelar.
    // A escrita entra no escopo dela, e o recorte multiempresa volta a valer.
    const result = await this.tenants.runFor(connection.companyId, async () =>
      this.orders.upsert({ connectionId: connection.connectionId, order }),
    );

    const summary = summarize(result.id, order);
    const metrics = await this.updateMetrics(connection, order, result.previousStatus, summary);

    // O evento sai depois da escrita: se o banco falhar, nenhuma TV mostra uma
    // venda que não existe.
    await this.events.publish({
      type: result.created ? REALTIME_EVENT.OrderCreated : REALTIME_EVENT.OrderUpdated,
      companyId: connection.companyId,
      payload: { order: summary, metrics },
    });

    return {
      ...result,
      companyId: connection.companyId,
      marketplaceId: connection.marketplaceId,
      metrics,
    };
  }

  private async updateMetrics(
    connection: MarketplaceConnection,
    order: Order,
    previousStatus: string | undefined,
    summary: OrderSummary,
  ): Promise<LiveMetrics> {
    const { companyId, timeZone } = connection;
    // O dia é o da venda no fuso da empresa — não o de hoje. Um webhook atrasado
    // precisa corrigir o dia certo.
    const key = { companyId, date: dayKey(order.placedAt, timeZone) };

    const delta = metricsDeltaFor(order, timeZone, previousStatus as OrderStatus | undefined);

    return this.metrics.apply(key, delta, summary);
  }

  private async resolveOrder(
    input: IngestMarketplaceOrderInput,
    connection: MarketplaceConnection,
  ): Promise<Order> {
    if (input.kind === "order") return input.order;

    const { companyId, marketplaceId } = connection;
    const provider = await this.providers.forCompany(companyId, marketplaceId);

    if (!provider) throw new UnknownProviderError(marketplaceId);

    return provider.fetchOrder(input.ref, connection);
  }
}

function summarize(id: string, order: Order): OrderSummary {
  return {
    id,
    externalId: order.externalId,
    marketplaceId: order.marketplaceId,
    status: order.status,
    grossAmountCents: order.grossAmount.cents,
    placedAt: order.placedAt.toISOString(),
    itemCount: order.items.length,
    // Título do primeiro item: é o que cabe numa linha de "últimas vendas".
    title: order.items[0]?.title ?? "Venda",
  };
}
