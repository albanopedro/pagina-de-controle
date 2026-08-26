import { InvariantViolationError } from "../errors/domain-error";
import { startOfDay, startOfMonth, startOfNextDay } from "./time-zone";

/** Intervalo semiaberto `[start, end)` — evita contar a virada duas vezes. */
export class DateRange {
  private constructor(
    readonly start: Date,
    readonly end: Date,
  ) {}

  static of(start: Date, end: Date): DateRange {
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
      throw new InvariantViolationError("Intervalo com data inválida");
    }
    if (end.getTime() <= start.getTime()) {
      throw new InvariantViolationError("Fim do intervalo deve ser posterior ao início", {
        start: start.toISOString(),
        end: end.toISOString(),
      });
    }
    return new DateRange(start, end);
  }

  /** O dia da empresa que contém `instant`. */
  static day(instant: Date, timeZone: string): DateRange {
    return DateRange.of(startOfDay(instant, timeZone), startOfNextDay(instant, timeZone));
  }

  /** O mês da empresa que contém `instant`. */
  static month(instant: Date, timeZone: string): DateRange {
    const start = startOfMonth(instant, timeZone);
    const nextMonth = new Date(start.getTime() + 32 * 24 * 60 * 60 * 1000);
    return DateRange.of(start, startOfMonth(nextMonth, timeZone));
  }

  /** O mesmo intervalo deslocado — base de "ontem", "semana passada", "mês anterior". */
  shiftedBy(milliseconds: number): DateRange {
    return DateRange.of(
      new Date(this.start.getTime() - milliseconds),
      new Date(this.end.getTime() - milliseconds),
    );
  }

  get durationMs(): number {
    return this.end.getTime() - this.start.getTime();
  }

  contains(instant: Date): boolean {
    const time = instant.getTime();
    return time >= this.start.getTime() && time < this.end.getTime();
  }

  /** Fração já decorrida do intervalo, entre 0 e 1. Base da projeção de receita. */
  elapsedFraction(now: Date): number {
    const elapsed = now.getTime() - this.start.getTime();
    if (elapsed <= 0) return 0;
    if (elapsed >= this.durationMs) return 1;
    return elapsed / this.durationMs;
  }
}
