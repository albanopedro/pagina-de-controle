import { InvariantViolationError } from "../errors/domain-error";

/**
 * Dinheiro em centavos inteiros.
 *
 * Float nunca toca valor monetário: `0.1 + 0.2 !== 0.3` vira divergência de
 * centavos na TV, e o cliente enxerga. O banco guarda `Decimal(14,2)`; o mapper
 * converte nas duas pontas.
 */
export class Money {
  private constructor(
    readonly cents: number,
    readonly currency: string,
  ) {}

  static fromCents(cents: number, currency = "BRL"): Money {
    if (!Number.isInteger(cents)) {
      throw new InvariantViolationError("Money exige centavos inteiros", { cents });
    }
    if (!Number.isSafeInteger(cents)) {
      throw new InvariantViolationError("Valor monetário fora do intervalo seguro", { cents });
    }
    return new Money(cents, currency);
  }

  /** Converte de unidade principal (reais) arredondando ao centavo mais próximo. */
  static fromMajorUnit(amount: number, currency = "BRL"): Money {
    if (!Number.isFinite(amount)) {
      throw new InvariantViolationError("Valor monetário precisa ser finito", { amount });
    }
    return Money.fromCents(Math.round(amount * 100), currency);
  }

  static zero(currency = "BRL"): Money {
    return new Money(0, currency);
  }

  static sum(values: readonly Money[], currency = "BRL"): Money {
    return values.reduce<Money>((total, value) => total.plus(value), Money.zero(currency));
  }

  get majorUnit(): number {
    return this.cents / 100;
  }

  get isZero(): boolean {
    return this.cents === 0;
  }

  plus(other: Money): Money {
    this.assertSameCurrency(other);
    return Money.fromCents(this.cents + other.cents, this.currency);
  }

  minus(other: Money): Money {
    this.assertSameCurrency(other);
    return Money.fromCents(this.cents - other.cents, this.currency);
  }

  times(factor: number): Money {
    return Money.fromCents(Math.round(this.cents * factor), this.currency);
  }

  /** Divisão com arredondamento — usada em ticket médio e projeções. */
  dividedBy(divisor: number): Money {
    if (divisor === 0) {
      throw new InvariantViolationError("Divisão de valor monetário por zero");
    }
    return Money.fromCents(Math.round(this.cents / divisor), this.currency);
  }

  compareTo(other: Money): number {
    this.assertSameCurrency(other);
    return this.cents - other.cents;
  }

  private assertSameCurrency(other: Money): void {
    if (this.currency !== other.currency) {
      throw new InvariantViolationError("Operação entre moedas diferentes", {
        left: this.currency,
        right: other.currency,
      });
    }
  }
}
