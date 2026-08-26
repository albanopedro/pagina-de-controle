import type { Money } from "../value-objects/money";

export type Comparison = {
  current: Money;
  previous: Money;
  difference: Money;
  /** Variação percentual. Ausente quando não há base de comparação. */
  changePercent: number | undefined;
  direction: "up" | "down" | "flat";
};

/**
 * Comparativo com ontem, semana passada ou mês anterior.
 *
 * Quando o período anterior foi zero, a variação percentual é `undefined` e não
 * "infinito" ou "100%": a TV mostra "sem base de comparação", que é honesto.
 */
export function compare(current: Money, previous: Money): Comparison {
  const difference = current.minus(previous);

  return {
    current,
    previous,
    difference,
    changePercent: previous.isZero ? undefined : (difference.cents / previous.cents) * 100,
    direction: difference.cents > 0 ? "up" : difference.cents < 0 ? "down" : "flat",
  };
}
