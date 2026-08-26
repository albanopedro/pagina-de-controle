import type {
  AuthorizationRequest,
  CodeExchange,
  MarketplaceEvent,
  MarketplaceProvider,
  OAuthTokens,
  OrderPage,
  OrderRef,
  ProviderCapabilities,
  ProviderContext,
  RawWebhook,
  RefreshRequest,
  WebhookVerification,
} from "@sld/application";
import { Money, Order, OrderItem, Product, type MarketplaceId } from "@sld/domain";
import { FAKE_CATALOG, type CatalogEntry } from "./catalog";

/**
 * Gerador determinístico simples.
 *
 * Semente explícita em vez de `Math.random` para que uma falha de teste possa
 * ser reproduzida: o mesmo `seed` produz sempre a mesma sequência de vendas.
 */
class SeededRandom {
  private state: number;

  constructor(seed: number) {
    // Mistura antes de usar: xorshift com semente pequena entrega as primeiras
    // saídas mal distribuídas, e sementes vizinhas (1 e 2) geram vendas quase
    // iguais — o que faria dado de demonstração parecer artificial.
    this.state = (Math.imul(seed || 1, 0x9e3779b1) ^ 0x85ebca6b) >>> 0 || 1;
    for (let index = 0; index < 8; index += 1) this.next();
  }

  next(): number {
    // xorshift32: barato e suficiente para dado de demonstração.
    this.state ^= this.state << 13;
    this.state ^= this.state >>> 17;
    this.state ^= this.state << 5;
    return (this.state >>> 0) / 0xffffffff;
  }

  between(min: number, max: number): number {
    return min + this.next() * (max - min);
  }

  intBetween(min: number, max: number): number {
    return Math.floor(this.between(min, max + 1));
  }

  pickWeighted(entries: readonly CatalogEntry[]): CatalogEntry {
    const total = entries.reduce((sum, entry) => sum + entry.weight, 0);
    let cursor = this.next() * total;

    for (const entry of entries) {
      cursor -= entry.weight;
      if (cursor <= 0) return entry;
    }

    return entries[entries.length - 1] as CatalogEntry;
  }
}

export type FakeProviderOptions = {
  seed?: number;
  /** Fatia de pedidos que nascem cancelados — exercita o caminho de estorno. */
  cancellationRate?: number;
};

/**
 * Marketplace simulado.
 *
 * Existe por uma razão de cronograma e uma de arquitetura:
 *
 * 1. Desbloqueia o pipeline inteiro — banco, fila, socket, TV — sem depender de
 *    credencial de marketplace, que costuma levar semanas para ser liberada.
 * 2. É o primeiro consumidor real da porta `MarketplaceProvider`. Uma abstração
 *    com uma única implementação é palpite; com duas, começa a ser projeto.
 *
 * Declara `webhooks: true` e `polling: true` de propósito: assim exercita os
 * dois caminhos de ingestão que os providers reais vão usar.
 */
export class FakeProvider implements MarketplaceProvider {
  readonly id: MarketplaceId = "FAKE";

  readonly capabilities: ProviderCapabilities = {
    webhooks: true,
    sqs: false,
    polling: true,
    catalog: true,
    stock: true,
  };

  private readonly random: SeededRandom;
  private readonly cancellationRate: number;
  private sequence = 0;

  constructor(options: FakeProviderOptions = {}) {
    this.random = new SeededRandom(options.seed ?? 20260727);
    this.cancellationRate = options.cancellationRate ?? 0.06;
  }

  // --- OAuth: o simulador não autentica contra nada -------------------------

  buildAuthorizationUrl({ state, redirectUri }: AuthorizationRequest): string {
    return `${redirectUri}?code=fake-code&state=${encodeURIComponent(state)}`;
  }

  async exchangeCode(_input: CodeExchange): Promise<OAuthTokens> {
    return Promise.resolve(this.tokens());
  }

  async refreshTokens(_input: RefreshRequest): Promise<OAuthTokens> {
    return Promise.resolve(this.tokens());
  }

  private tokens(): OAuthTokens {
    return {
      accessToken: "fake-access-token",
      refreshToken: "fake-refresh-token",
      expiresAt: new Date(Date.now() + 6 * 60 * 60 * 1000),
      scopes: ["read", "offline_access"],
      externalAccountId: "fake-seller",
    };
  }

  // --- Webhook -------------------------------------------------------------

  verifyWebhook(raw: RawWebhook): WebhookVerification {
    const signature = raw.headers["x-fake-signature"];
    if (signature !== "simulado") return { valid: false, reason: "assinatura ausente" };

    const eventId = raw.headers["x-fake-event-id"];
    return { valid: true, ...(typeof eventId === "string" ? { externalEventId: eventId } : {}) };
  }

  parseWebhook(raw: RawWebhook): MarketplaceEvent[] {
    const payload = JSON.parse(raw.rawBody.toString("utf8")) as {
      topic?: string;
      seller_id?: string;
      order_id?: string;
    };

    if (!payload.order_id) return [];

    return [
      {
        topic: payload.topic ?? "orders",
        externalAccountId: payload.seller_id ?? "fake-seller",
        resource: { kind: "order", externalId: payload.order_id },
      },
    ];
  }

  // --- Leitura -------------------------------------------------------------

  async fetchOrder(ref: OrderRef, _context: ProviderContext): Promise<Order> {
    return Promise.resolve(this.buildOrder(ref.externalId, new Date()));
  }

  async listOrdersSince(since: Date, _context: ProviderContext): Promise<OrderPage> {
    // Distribui as vendas ao longo do período pedido, sem passar de agora.
    const now = Date.now();
    const span = Math.max(now - since.getTime(), 60_000);
    const count = this.random.intBetween(3, 12);

    const orders = Array.from({ length: count }, () => {
      const placedAt = new Date(since.getTime() + this.random.next() * span);
      return this.buildOrder(this.nextExternalId(), placedAt);
    }).sort((a, b) => a.placedAt.getTime() - b.placedAt.getTime());

    return Promise.resolve({ orders });
  }

  async listProducts(_context: ProviderContext): Promise<Product[]> {
    return Promise.resolve(
      FAKE_CATALOG.map((entry) =>
        Product.create({
          marketplaceId: this.id,
          externalId: entry.externalId,
          title: entry.title,
          sku: entry.sku,
          category: entry.category,
          price: Money.fromCents(entry.priceCents),
          stock: entry.stock,
        }),
      ),
    );
  }

  // --- Geração --------------------------------------------------------------

  /** Gera um pedido pronto para ingestão. Usado pelo simulador de vendas ao vivo. */
  generateOrder(placedAt: Date = new Date()): Order {
    return this.buildOrder(this.nextExternalId(), placedAt);
  }

  private nextExternalId(): string {
    this.sequence += 1;
    return `FAKE-ORD-${Date.now().toString(36)}-${this.sequence}`;
  }

  private buildOrder(externalId: string, placedAt: Date): Order {
    const itemCount = this.random.next() < 0.7 ? 1 : this.random.intBetween(2, 3);

    const items = Array.from({ length: itemCount }, () => {
      const entry = this.random.pickWeighted(FAKE_CATALOG);
      return OrderItem.create({
        title: entry.title,
        sku: entry.sku,
        category: entry.category,
        externalProductId: entry.externalId,
        quantity: this.random.next() < 0.8 ? 1 : this.random.intBetween(2, 4),
        unitPrice: Money.fromCents(entry.priceCents),
      });
    });

    const gross = Money.sum(items.map((item) => item.totalPrice));
    // Comissão típica de marketplace no Brasil: 11% a 16% do valor bruto.
    const fee = gross.times(this.random.between(0.11, 0.16));
    const cancelled = this.random.next() < this.cancellationRate;

    return Order.create({
      marketplaceId: this.id,
      externalId,
      status: cancelled ? "CANCELLED" : "PAID",
      grossAmount: gross,
      feeAmount: fee,
      shippingAmount: Money.fromCents(this.random.intBetween(0, 2) * 990),
      placedAt,
      ...(cancelled ? {} : { paidAt: placedAt }),
      customerExternalId: `FAKE-CLI-${this.random.intBetween(1, 40)}`,
      items,
    });
  }
}
