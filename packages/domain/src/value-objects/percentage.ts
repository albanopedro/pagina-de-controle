import { InvariantViolationError } from "../errors/domain-error";

/**
 * Percentual em escala 0–100, sem teto: uma meta pode ser superada em 240%,
 * e a barra de progresso é que se encarrega de limitar a exibição.
 */
export class Percentage {
  private constructor(readonly value: number) {}

  static of(value: number): Percentage {
    if (!Number.isFinite(value)) {
      throw new InvariantViolationError("Percentual precisa ser finito", { value });
    }
    if (value < 0) {
      throw new InvariantViolationError("Percentual não pode ser negativo", { value });
    }
    return new Percentage(value);
  }

  static ratio(part: number, whole: number): Percentage {
    if (whole <= 0) return Percentage.of(0);
    return Percentage.of((part / whole) * 100);
  }

  /** Valor limitado a 100, para largura de barra de progresso. */
  get capped(): number {
    return Math.min(this.value, 100);
  }

  toFixed(digits = 1): string {
    return this.value.toFixed(digits);
  }
}
