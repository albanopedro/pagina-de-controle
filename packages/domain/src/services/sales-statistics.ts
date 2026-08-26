import { Money } from "../value-objects/money";

/** Receita dividida por pedidos. Sem pedidos, o ticket é zero — não é indefinido. */
export function calculateAverageTicket(revenue: Money, orderCount: number): Money {
  if (orderCount <= 0) return Money.zero(revenue.currency);
  return revenue.dividedBy(orderCount);
}

/**
 * Tempo médio entre vendas, em milissegundos.
 *
 * Usa o intervalo decorrido dividido pelos intervalos *entre* vendas (n-1), não
 * pelo número de vendas: com uma única venda no dia não existe intervalo a medir.
 */
export function calculateAverageTimeBetweenSales(
  saleInstants: readonly Date[],
): number | undefined {
  if (saleInstants.length < 2) return undefined;

  const sorted = [...saleInstants].sort((a, b) => a.getTime() - b.getTime());
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  if (!first || !last) return undefined;

  return (last.getTime() - first.getTime()) / (sorted.length - 1);
}
