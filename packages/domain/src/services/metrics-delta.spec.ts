import { describe, expect, it } from "vitest";
import { Order, OrderItem } from "../entities/order";
import { Money } from "../value-objects/money";
import { isEmptyDelta, metricsDeltaFor } from "./metrics-delta";

const SP = "America/Sao_Paulo";

const order = (status: Parameters<typeof Order.create>[0]["status"] = "PAID") =>
  Order.create({
    marketplaceId: "FAKE",
    externalId: "ORD-1",
    status,
    grossAmount: Money.fromCents(10_000),
    // 27/07/2026 às 15h UTC = 12h em São Paulo.
    placedAt: new Date("2026-07-27T15:00:00Z"),
    customerExternalId: "CLI-9",
    items: [
      OrderItem.create({
        title: "Trava Azul",
        externalProductId: "P-1",
        quantity: 2,
        unitPrice: Money.fromCents(5_000),
      }),
    ],
  });

describe("metricsDeltaFor", () => {
  it("venda nova que fatura soma tudo", () => {
    const delta = metricsDeltaFor(order(), SP);

    expect(delta).toMatchObject({
      revenueCents: 10_000,
      orders: 1,
      units: 2,
      marketplaceId: "FAKE",
      buyerExternalId: "CLI-9",
    });
    expect(delta.products).toEqual([
      { key: "P-1", title: "Trava Azul", units: 2, revenueCents: 10_000 },
    ]);
  });

  it("usa a hora local da empresa, não a do servidor", () => {
    // 15h UTC é 12h em São Paulo — o gráfico por hora precisa da hora local.
    expect(metricsDeltaFor(order(), SP).hour).toBe(12);
    expect(metricsDeltaFor(order(), "UTC").hour).toBe(15);
  });

  it("venda que já nasce cancelada não entra", () => {
    const delta = metricsDeltaFor(order("CANCELLED"), SP);

    expect(isEmptyDelta(delta)).toBe(true);
    expect(delta.products).toEqual([]);
  });

  it("cancelamento posterior reverte o faturamento", () => {
    const delta = metricsDeltaFor(order("CANCELLED"), SP, "PAID");

    expect(delta).toMatchObject({ revenueCents: -10_000, orders: -1, units: -2 });
    expect(delta.products[0]).toMatchObject({ units: -2, revenueCents: -10_000 });
  });

  it("devolução também reverte", () => {
    expect(metricsDeltaFor(order("REFUNDED"), SP, "DELIVERED").revenueCents).toBe(-10_000);
  });

  it("venda que volta a valer soma de novo", () => {
    const delta = metricsDeltaFor(order("PAID"), SP, "CANCELLED");

    expect(delta).toMatchObject({ revenueCents: 10_000, orders: 1, units: 2 });
  });

  it("mudança entre status que faturam não mexe em nada", () => {
    // Reprocessar webhook não pode contar a mesma venda duas vezes.
    for (const [before, after] of [
      ["PAID", "SHIPPED"],
      ["SHIPPED", "DELIVERED"],
      ["PAID", "PAID"],
    ] as const) {
      expect(isEmptyDelta(metricsDeltaFor(order(after), SP, before))).toBe(true);
    }
  });

  it("pendente que vira pago entra no faturamento naquele momento", () => {
    // É o caminho normal do Mercado Livre: confirmed → payment_in_process → paid.
    const delta = metricsDeltaFor(order("PAID"), SP, "PENDING");

    expect(delta).toMatchObject({ revenueCents: 10_000, orders: 1 });
  });

  it("pedido que nasce pendente ainda não conta", () => {
    expect(isEmptyDelta(metricsDeltaFor(order("PENDING"), SP))).toBe(true);
  });

  it("mudança entre status que não faturam não mexe em nada", () => {
    expect(isEmptyDelta(metricsDeltaFor(order("REFUNDED"), SP, "CANCELLED"))).toBe(true);
  });

  it("usa o título como chave quando o anúncio não tem id", () => {
    const semId = Order.create({
      marketplaceId: "FAKE",
      externalId: "ORD-2",
      status: "PAID",
      grossAmount: Money.fromCents(1_000),
      placedAt: new Date("2026-07-27T15:00:00Z"),
      items: [
        OrderItem.create({ title: "Sem id", quantity: 1, unitPrice: Money.fromCents(1_000) }),
      ],
    });

    expect(metricsDeltaFor(semId, SP).products[0]?.key).toBe("Sem id");
  });
});
