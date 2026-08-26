import type { DateRange } from "../value-objects/date-range";
import { Money } from "../value-objects/money";

export type RevenueForecast = {
  /** Projeção para o fim do período, na velocidade atual. */
  projected: Money;
  /** Receita por hora observada até agora. */
  ratePerHour: Money;
  /** `false` quando ainda há pouco tempo decorrido para projetar com sentido. */
  reliable: boolean;
};

/** Abaixo disso a extrapolação amplifica ruído: uma venda às 00h05 projetaria o mês. */
const MINIMUM_ELAPSED_FRACTION = 0.05;

/**
 * Extrapolação linear simples, de propósito.
 *
 * Um modelo com curva horária seria mais preciso, mas exige histórico que a
 * empresa recém-conectada não tem — e a TV precisa de um número desde o dia um.
 * O campo `reliable` deixa a incerteza explícita em vez de escondê-la.
 */
export function forecastRevenue(
  currentRevenue: Money,
  period: DateRange,
  now: Date,
): RevenueForecast {
  const elapsedFraction = period.elapsedFraction(now);
  const elapsedHours = (period.durationMs * elapsedFraction) / 3_600_000;

  const ratePerHour =
    elapsedHours > 0 ? currentRevenue.dividedBy(elapsedHours) : Money.zero(currentRevenue.currency);

  if (elapsedFraction < MINIMUM_ELAPSED_FRACTION) {
    return { projected: currentRevenue, ratePerHour, reliable: false };
  }

  return {
    projected: currentRevenue.dividedBy(elapsedFraction),
    ratePerHour,
    reliable: true,
  };
}
