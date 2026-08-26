import { emptyMetrics, REALTIME_EVENT, type LiveMetrics } from "@sld/contracts/realtime";
import { Money, Order, OrderItem, type MarketplaceId, type MetricsDelta } from "@sld/domain";
import { describe, expect, it } from "vitest";
import type {
  ConnectionRepository,
  MarketplaceConnection,
} from "../../ports/connection-repository";
import type { EventPublisher, PublishedEvent } from "../../ports/event-publisher";
import type { MarketplaceProvider, OrderRef } from "../../ports/marketplace-provider";
import type { MetricsKey, MetricsStore } from "../../ports/metrics-store";
import type { IngestedOrder, OrderRepository } from "../../ports/order-repository";
import type { ProviderFactory } from "../../ports/provider-factory";
import { UnknownProviderError } from "../../ports/provider-factory";
import type { TenantScope } from "../../ports/tenant-scope";
import {
  ConnectionNotFoundError,
  IngestMarketplaceOrder,
  type IngestMarketplaceOrderDeps,
} from "./ingest-marketplace-order";

/**
 * Dublês em memória, não mocks.
 *
 * O caso de uso não conhece Prisma, Redis nem HTTP — testá-lo assim é rápido,
 * estável e prova a regra em si, não a fiação. A integração real é exercitada
 * no teste do repositório.
 */

const CONNECTION: MarketplaceConnection = {
  connectionId: "conn-1",
  companyId: "company-1",
  marketplaceId: "FAKE",
  externalAccountId: "seller-1",
  accessToken: "token",
  timeZone: "America/Sao_Paulo",
};

function makeOrder(externalId = "ORD-1", status: "PAID" | "CANCELLED" = "PAID"): Order {
  return Order.create({
    marketplaceId: "FAKE",
    externalId,
    status,
    grossAmount: Money.fromCents(10_000),
    feeAmount: Money.fromCents(1_400),
    placedAt: new Date("2026-07-27T15:00:00Z"),
    items: [
      OrderItem.create({ title: "Trava Azul", quantity: 2, unitPrice: Money.fromCents(5_000) }),
    ],
  });
}

class FakeConnections implements ConnectionRepository {
  calls = 0;

  constructor(private readonly connections: MarketplaceConnection[] = [CONNECTION]) {}

  async findById(connectionId: string): Promise<MarketplaceConnection | undefined> {
    this.calls += 1;
    return Promise.resolve(this.connections.find((c) => c.connectionId === connectionId));
  }

  async findByExternalAccount(): Promise<MarketplaceConnection | undefined> {
    return Promise.resolve(undefined);
  }
}

class FakeOrders implements OrderRepository {
  readonly saved: { connectionId: string; order: Order }[] = [];
  private readonly seen = new Set<string>();

  async upsert(input: { connectionId: string; order: Order }): Promise<IngestedOrder> {
    this.saved.push(input);

    const key = `${input.connectionId}:${input.order.externalId}`;
    const created = !this.seen.has(key);
    this.seen.add(key);

    return Promise.resolve({ id: key, created, ...(created ? {} : { previousStatus: "PAID" }) });
  }
}

class FakeRegistry implements ProviderFactory {
  fetched: OrderRef[] = [];

  constructor(private readonly available = true) {}

  implemented(): MarketplaceId[] {
    return ["FAKE"];
  }

  async forCompany(
    _companyId: string,
    id: MarketplaceId,
  ): Promise<MarketplaceProvider | undefined> {
    if (!this.available) return Promise.resolve(undefined);
    return Promise.resolve(this.build(id));
  }

  private build(id: MarketplaceId): MarketplaceProvider {
    const fetched = this.fetched;
    return {
      id,
      capabilities: { webhooks: true, sqs: false, polling: true, catalog: true, stock: true },
      buildAuthorizationUrl: () => "",
      exchangeCode: () => Promise.reject(new Error("não usado")),
      refreshTokens: () => Promise.reject(new Error("não usado")),
      verifyWebhook: () => ({ valid: true }),
      parseWebhook: () => [],
      fetchOrder: (ref) => {
        fetched.push(ref);
        return Promise.resolve(makeOrder(ref.externalId));
      },
      listOrdersSince: () => Promise.resolve({ orders: [] }),
      listProducts: () => Promise.resolve([]),
    };
  }
}

class FakeMetrics implements MetricsStore {
  readonly applied: { key: MetricsKey; delta: MetricsDelta }[] = [];
  private revenueCents = 0;

  async apply(key: MetricsKey, delta: MetricsDelta): Promise<LiveMetrics> {
    this.applied.push({ key, delta });
    this.revenueCents += delta.revenueCents;
    return Promise.resolve({ ...emptyMetrics(key.date), revenueCents: this.revenueCents });
  }

  async read(key: MetricsKey): Promise<LiveMetrics> {
    return Promise.resolve(emptyMetrics(key.date));
  }

  /**
   * A ingestão nunca reconstrói o cache — quem faz isso é a reconciliação
   * horária, quando o Redis some. Aqui o método existe só para satisfazer a
   * porta; se um dia a ingestão passar a chamá-lo, este `throw` avisa.
   */
  async restore(): Promise<void> {
    throw new Error("FakeMetrics.restore não deveria ser chamado pela ingestão");
  }
}

class FakeEvents implements EventPublisher {
  readonly published: PublishedEvent[] = [];

  async publish(event: PublishedEvent): Promise<void> {
    this.published.push(event);
    return Promise.resolve();
  }
}

class FakeTenantScope implements TenantScope {
  readonly opened: string[] = [];

  async runFor<T>(companyId: string, fn: () => Promise<T>): Promise<T> {
    this.opened.push(companyId);
    return fn();
  }
}

function build(overrides: Partial<IngestMarketplaceOrderDeps> = {}) {
  const deps: IngestMarketplaceOrderDeps = {
    connections: new FakeConnections(),
    providers: new FakeRegistry(),
    orders: new FakeOrders(),
    tenants: new FakeTenantScope(),
    metrics: new FakeMetrics(),
    events: new FakeEvents(),
    ...overrides,
  };

  return new IngestMarketplaceOrder(deps);
}

describe("IngestMarketplaceOrder", () => {
  it("grava um pedido que já veio completo, sem chamar o marketplace", async () => {
    const providers = new FakeRegistry();
    const orders = new FakeOrders();

    const result = await build({ providers, orders }).execute({
      kind: "order",
      connectionId: "conn-1",
      order: makeOrder(),
    });

    expect(result).toMatchObject({ created: true, companyId: "company-1", marketplaceId: "FAKE" });
    expect(providers.fetched).toHaveLength(0);
    expect(orders.saved).toHaveLength(1);
  });

  it("busca o pedido quando o webhook traz só a referência", async () => {
    const providers = new FakeRegistry();
    const orders = new FakeOrders();

    await build({ providers, orders }).execute({
      kind: "reference",
      connectionId: "conn-1",
      ref: { kind: "order", externalId: "ORD-99" },
    });

    // O Mercado Livre notifica `{ topic, resource }` e obriga essa segunda chamada.
    expect(providers.fetched).toEqual([{ kind: "order", externalId: "ORD-99" }]);
    expect(orders.saved[0]?.order.externalId).toBe("ORD-99");
  });

  it("resolve a conexão uma única vez", async () => {
    const connections = new FakeConnections();

    await build({ connections }).execute({
      kind: "reference",
      connectionId: "conn-1",
      ref: { kind: "order", externalId: "ORD-1" },
    });

    expect(connections.calls).toBe(1);
  });

  it("reprocessar o mesmo pedido não cria outra venda", async () => {
    const useCase = build();
    const input = { kind: "order", connectionId: "conn-1", order: makeOrder() } as const;

    const first = await useCase.execute(input);
    const second = await useCase.execute(input);

    expect(first.created).toBe(true);
    expect(second.created).toBe(false);
    expect(second.previousStatus).toBe("PAID");
  });

  it("abre o contexto da empresa que a conexão revelou", async () => {
    const tenants = new FakeTenantScope();

    await build({ tenants }).execute({
      kind: "order",
      connectionId: "conn-1",
      order: makeOrder(),
    });

    // A ingestão começa sem empresa; ela só existe depois de resolver a conexão.
    expect(tenants.opened).toEqual(["company-1"]);
  });

  it("aplica as métricas no dia da venda, no fuso da empresa", async () => {
    const metrics = new FakeMetrics();

    await build({ metrics }).execute({
      kind: "order",
      connectionId: "conn-1",
      order: makeOrder(),
    });

    // 27/07 às 15h UTC ainda é 27/07, mas às 12h em São Paulo.
    expect(metrics.applied[0]?.key).toEqual({ companyId: "company-1", date: "2026-07-27" });
    expect(metrics.applied[0]?.delta).toMatchObject({ revenueCents: 10_000, orders: 1, hour: 12 });
  });

  it("reprocessar sem mudança de status não mexe nas métricas", async () => {
    const metrics = new FakeMetrics();
    const useCase = build({ metrics });
    const input = { kind: "order", connectionId: "conn-1", order: makeOrder() } as const;

    await useCase.execute(input);
    await useCase.execute(input);

    // Delta zerado na segunda passagem, senão a venda contaria duas vezes.
    expect(metrics.applied[1]?.delta).toMatchObject({ revenueCents: 0, orders: 0 });
  });

  it("cancelamento posterior reverte o faturamento", async () => {
    const metrics = new FakeMetrics();
    const useCase = build({ metrics });

    await useCase.execute({ kind: "order", connectionId: "conn-1", order: makeOrder() });
    await useCase.execute({
      kind: "order",
      connectionId: "conn-1",
      order: makeOrder("ORD-1", "CANCELLED"),
    });

    expect(metrics.applied[1]?.delta.revenueCents).toBe(-10_000);
  });

  it("publica venda nova como order.created, com as métricas já atualizadas", async () => {
    const events = new FakeEvents();

    await build({ events }).execute({
      kind: "order",
      connectionId: "conn-1",
      order: makeOrder(),
    });

    expect(events.published).toHaveLength(1);
    expect(events.published[0]).toMatchObject({
      type: REALTIME_EVENT.OrderCreated,
      companyId: "company-1",
    });

    // A TV aplica o que recebe em vez de fazer a própria aritmética.
    const payload = events.published[0]?.payload as {
      metrics: LiveMetrics;
      order: { title: string };
    };
    expect(payload.metrics.revenueCents).toBe(10_000);
    expect(payload.order.title).toBe("Trava Azul");
  });

  it("publica reprocessamento como order.updated", async () => {
    const events = new FakeEvents();
    const useCase = build({ events });
    const input = { kind: "order", connectionId: "conn-1", order: makeOrder() } as const;

    await useCase.execute(input);
    await useCase.execute(input);

    expect(events.published.map((event) => event.type)).toEqual([
      REALTIME_EVENT.OrderCreated,
      REALTIME_EVENT.OrderUpdated,
    ]);
  });

  it("falha quando a conexão não existe", async () => {
    const useCase = build({ connections: new FakeConnections([]) });

    await expect(
      useCase.execute({ kind: "order", connectionId: "sumiu", order: makeOrder() }),
    ).rejects.toThrow(ConnectionNotFoundError);
  });

  it("falha quando o marketplace não tem credencial configurada", async () => {
    const useCase = build({ providers: new FakeRegistry(false) });

    await expect(
      useCase.execute({
        kind: "reference",
        connectionId: "conn-1",
        ref: { kind: "order", externalId: "ORD-1" },
      }),
    ).rejects.toThrow(UnknownProviderError);
  });

  it("não publica evento quando a ingestão falha", async () => {
    const events = new FakeEvents();
    const useCase = build({ events, connections: new FakeConnections([]) });

    await expect(
      useCase.execute({ kind: "order", connectionId: "sumiu", order: makeOrder() }),
    ).rejects.toThrow();

    // Nenhuma TV pode mostrar uma venda que não existe no banco.
    expect(events.published).toHaveLength(0);
  });
});
