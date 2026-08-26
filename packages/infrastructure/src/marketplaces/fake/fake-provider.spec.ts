import { describe, expect, it } from "vitest";
import { FAKE_CATALOG } from "./catalog";
import { FakeProvider } from "./fake-provider";

const CONTEXT = {
  connectionId: "conn-1",
  externalAccountId: "fake-seller",
  accessToken: "",
};

describe("FakeProvider", () => {
  it("é determinístico: a mesma semente produz a mesma venda", () => {
    const a = new FakeProvider({ seed: 42 }).generateOrder(new Date("2026-07-27T12:00:00Z"));
    const b = new FakeProvider({ seed: 42 }).generateOrder(new Date("2026-07-27T12:00:00Z"));

    expect(a.grossAmount.cents).toBe(b.grossAmount.cents);
    expect(a.items.map((item) => item.title)).toEqual(b.items.map((item) => item.title));
  });

  it("sementes vizinhas produzem sequências diferentes", () => {
    // Sequência, não um pedido só: com 8 produtos no catálogo, duas vendas
    // isoladas coincidirem é esperado e não diria nada sobre o gerador.
    const sequenceFor = (seed: number) => {
      const provider = new FakeProvider({ seed });
      return Array.from({ length: 10 }, () => provider.generateOrder().grossAmount.cents);
    };

    expect(sequenceFor(1)).not.toEqual(sequenceFor(2));
  });

  it("gera pedidos coerentes: bruto é a soma dos itens", () => {
    const provider = new FakeProvider({ seed: 7 });

    for (let index = 0; index < 50; index += 1) {
      const order = provider.generateOrder();
      const sum = order.items.reduce((total, item) => total + item.totalPrice.cents, 0);

      expect(order.grossAmount.cents).toBe(sum);
      expect(order.netAmount.cents).toBeLessThan(order.grossAmount.cents);
      expect(order.items.length).toBeGreaterThan(0);
    }
  });

  it("usa apenas produtos do catálogo", () => {
    const titles = new Set(FAKE_CATALOG.map((entry) => entry.title));
    const provider = new FakeProvider({ seed: 3 });

    for (let index = 0; index < 30; index += 1) {
      for (const item of provider.generateOrder().items) {
        expect(titles.has(item.title)).toBe(true);
      }
    }
  });

  it("produz cancelamentos, para exercitar o caminho de estorno", () => {
    const provider = new FakeProvider({ seed: 11, cancellationRate: 0.5 });
    const statuses = Array.from({ length: 60 }, () => provider.generateOrder().status);

    expect(statuses).toContain("CANCELLED");
    expect(statuses).toContain("PAID");
  });

  it("nenhum cancelamento quando a taxa é zero", () => {
    const provider = new FakeProvider({ seed: 5, cancellationRate: 0 });
    const statuses = Array.from({ length: 40 }, () => provider.generateOrder().status);

    expect(new Set(statuses)).toEqual(new Set(["PAID"]));
  });

  it("declara as capacidades que realmente implementa", () => {
    const provider = new FakeProvider();

    // Exercita os dois caminhos de ingestão que os providers reais vão usar.
    expect(provider.capabilities).toMatchObject({ webhooks: true, polling: true, sqs: false });
  });

  it("recusa webhook sem assinatura", () => {
    const provider = new FakeProvider();
    const raw = { headers: {}, rawBody: Buffer.from("{}"), path: "/webhooks/fake" };

    expect(provider.verifyWebhook(raw)).toMatchObject({ valid: false });
  });

  it("aceita webhook assinado e extrai a referência do pedido", () => {
    const provider = new FakeProvider();
    const raw = {
      headers: { "x-fake-signature": "simulado", "x-fake-event-id": "evt-1" },
      rawBody: Buffer.from(JSON.stringify({ topic: "orders", order_id: "ORD-7" })),
      path: "/webhooks/fake",
    };

    expect(provider.verifyWebhook(raw)).toMatchObject({ valid: true, externalEventId: "evt-1" });
    // O webhook traz só a referência — o pedido precisa ser buscado depois.
    expect(provider.parseWebhook(raw)).toEqual([
      {
        topic: "orders",
        externalAccountId: "fake-seller",
        resource: { kind: "order", externalId: "ORD-7" },
      },
    ]);
  });

  it("varre pedidos dentro do período pedido, em ordem cronológica", async () => {
    const since = new Date(Date.now() - 6 * 60 * 60 * 1000);
    const { orders } = await new FakeProvider({ seed: 9 }).listOrdersSince(since, CONTEXT);

    expect(orders.length).toBeGreaterThan(0);
    for (const order of orders) {
      expect(order.placedAt.getTime()).toBeGreaterThanOrEqual(since.getTime());
      expect(order.placedAt.getTime()).toBeLessThanOrEqual(Date.now());
    }

    const times = orders.map((order) => order.placedAt.getTime());
    expect(times).toEqual([...times].sort((a, b) => a - b));
  });

  it("expõe o catálogo, incluindo produto sem estoque", async () => {
    const products = await new FakeProvider().listProducts(CONTEXT);

    expect(products).toHaveLength(FAKE_CATALOG.length);
    expect(products.some((product) => product.isOutOfStock)).toBe(true);
  });
});
