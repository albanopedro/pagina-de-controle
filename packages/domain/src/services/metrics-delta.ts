import { statusCountsAsRevenue, type Order, type OrderStatus } from "../entities/order";
import type { MarketplaceId } from "../value-objects/marketplace-id";
import { hourOfDay } from "../value-objects/time-zone";

export type ProductDelta = {
  /** Identificador do anúncio no marketplace, ou o título quando não houver. */
  key: string;
  title: string;
  units: number;
  revenueCents: number;
};

/**
 * Efeito de uma venda sobre as métricas do dia.
 *
 * Delta, e não valor absoluto, porque o mesmo pedido passa por aqui mais de uma
 * vez: marketplaces reenviam webhooks e mudam status depois da venda. Somar o
 * valor absoluto a cada passagem contaria a mesma venda duas vezes.
 */
export type CategoryDelta = {
  name: string;
  units: number;
  revenueCents: number;
};

export type MetricsDelta = {
  revenueCents: number;
  orders: number;
  units: number;
  /** Hora local da empresa, 0–23. Alimenta o gráfico por hora. */
  hour: number;
  marketplaceId: MarketplaceId;
  buyerExternalId?: string;
  products: ProductDelta[];
  categories: CategoryDelta[];
};

export function isEmptyDelta(delta: MetricsDelta): boolean {
  return delta.revenueCents === 0 && delta.orders === 0 && delta.units === 0;
}

function fullDelta(order: Order, timeZone: string, sign: 1 | -1): MetricsDelta {
  const products = order.items.map((item) => ({
    key: item.externalProductId ?? item.title,
    title: item.title,
    units: sign * item.quantity,
    revenueCents: sign * item.totalPrice.cents,
  }));

  // Itens da mesma categoria são somados antes de virar delta: o ranking conta
  // categoria, e um pedido com dois itens da mesma não deve incrementá-la duas vezes.
  const byCategory = new Map<string, CategoryDelta>();

  for (const item of order.items) {
    if (!item.category) continue;

    const current = byCategory.get(item.category) ?? {
      name: item.category,
      units: 0,
      revenueCents: 0,
    };

    current.units += sign * item.quantity;
    current.revenueCents += sign * item.totalPrice.cents;
    byCategory.set(item.category, current);
  }

  return {
    revenueCents: sign * order.grossAmount.cents,
    orders: sign,
    units: sign * order.unitCount,
    hour: hourOfDay(order.placedAt, timeZone),
    marketplaceId: order.marketplaceId,
    ...(order.customerExternalId ? { buyerExternalId: order.customerExternalId } : {}),
    products,
    categories: [...byCategory.values()],
  };
}

function emptyDelta(order: Order, timeZone: string): MetricsDelta {
  return {
    revenueCents: 0,
    orders: 0,
    units: 0,
    hour: hourOfDay(order.placedAt, timeZone),
    marketplaceId: order.marketplaceId,
    products: [],
    categories: [],
  };
}

/**
 * Quanto uma ingestão muda nas métricas do dia.
 *
 * Os quatro casos que importam:
 *
 *  - venda nova que fatura      → soma tudo
 *  - venda nova já cancelada    → nada (nunca entrou)
 *  - venda que foi cancelada    → subtrai tudo, revertendo o faturamento
 *  - venda que voltou a valer   → soma de volta
 *
 * Quando o status muda entre dois estados que faturam (pago → enviado), o delta
 * é zero: assume-se que os valores não mudaram. Marketplaces raramente alteram
 * o total de um pedido já pago, e a reconciliação noturna corrige o que escapar.
 */
export function metricsDeltaFor(
  order: Order,
  timeZone: string,
  previousStatus?: OrderStatus,
): MetricsDelta {
  const countedBefore = previousStatus !== undefined && statusCountsAsRevenue(previousStatus);
  const countsNow = order.countsAsRevenue;

  if (countedBefore === countsNow) return emptyDelta(order, timeZone);

  return fullDelta(order, timeZone, countsNow ? 1 : -1);
}
