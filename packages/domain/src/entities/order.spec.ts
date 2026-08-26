import { describe, expect, it } from "vitest";
import { InvariantViolationError } from "../errors/domain-error";
import { Money } from "../value-objects/money";
import { Order, OrderItem } from "./order";

const item = (quantity: number, unitCents: number) =>
  OrderItem.create({ title: "Trava Azul", quantity, unitPrice: Money.fromCents(unitCents) });

const order = (overrides: Partial<Parameters<typeof Order.create>[0]> = {}) =>
  Order.create({
    marketplaceId: "FAKE",
    externalId: "ORD-1",
    status: "PAID",
    grossAmount: Money.fromCents(10_000),
    feeAmount: Money.fromCents(1_400),
    placedAt: new Date("2026-07-27T15:00:00Z"),
    items: [item(2, 5_000)],
    ...overrides,
  });

describe("OrderItem", () => {
  it("calcula o total do item", () => {
    expect(item(3, 1_800).totalPrice.cents).toBe(5_400);
  });

  it("recusa quantidade zero ou fracionada", () => {
    expect(() => item(0, 100)).toThrow(InvariantViolationError);
    expect(() => item(1.5, 100)).toThrow(InvariantViolationError);
  });
});

describe("Order", () => {
  it("líquido é o bruto menos a comissão", () => {
    expect(order().netAmount.cents).toBe(8_600);
  });

  it("soma as unidades de todos os itens", () => {
    expect(order({ items: [item(2, 5_000), item(3, 1_000)] }).unitCount).toBe(5);
  });

  it("comissão e frete são zero quando não informados", () => {
    const bare = order({ feeAmount: undefined, shippingAmount: undefined });

    expect(bare.feeAmount.isZero).toBe(true);
    expect(bare.shippingAmount.isZero).toBe(true);
    expect(bare.netAmount.cents).toBe(10_000);
  });

  it("pendente, cancelado e devolvido não entram no faturamento", () => {
    // A regra vive na entidade justamente para que nenhuma tela conte diferente.
    // Pendente sai da conta porque o pagamento ainda não entrou.
    for (const status of ["PENDING", "CANCELLED", "REFUNDED"] as const) {
      const cancelled = order({ status });
      expect(cancelled.countsAsRevenue).toBe(false);
      expect(cancelled.revenue.isZero).toBe(true);
    }
  });

  it("pago, enviado e entregue entram no faturamento", () => {
    for (const status of ["PAID", "SHIPPED", "DELIVERED"] as const) {
      expect(order({ status }).revenue.cents).toBe(10_000);
    }
  });

  it("recusa pedido sem itens", () => {
    expect(() => order({ items: [] })).toThrow(InvariantViolationError);
  });

  it("recusa data inválida", () => {
    expect(() => order({ placedAt: new Date("não é data") })).toThrow(InvariantViolationError);
  });

  it("recusa identificador vazio", () => {
    expect(() => order({ externalId: "  " })).toThrow(InvariantViolationError);
  });
});
