import { describe, expect, it } from "vitest";
import { DateRange } from "./date-range";
import { dayKey, startOfDay, startOfMonth, startOfNextDay } from "./time-zone";

const SP = "America/Sao_Paulo";

describe("fuso da empresa", () => {
  it("uma venda às 22h em São Paulo pertence ao dia local, não ao dia UTC", () => {
    // 2026-07-27 22:30 em São Paulo (UTC-3) = 2026-07-28 01:30 UTC.
    const sale = new Date("2026-07-28T01:30:00.000Z");

    expect(dayKey(sale, SP)).toBe("2026-07-27");
    expect(dayKey(sale, "UTC")).toBe("2026-07-28");
  });

  it("início do dia em São Paulo é 03:00 UTC no inverno", () => {
    const instant = new Date("2026-07-27T15:00:00.000Z");

    expect(startOfDay(instant, SP).toISOString()).toBe("2026-07-27T03:00:00.000Z");
  });

  it("dia seguinte avança exatamente um dia", () => {
    const instant = new Date("2026-07-27T15:00:00.000Z");

    expect(startOfNextDay(instant, SP).toISOString()).toBe("2026-07-28T03:00:00.000Z");
  });

  it("atravessa mudança de horário de verão sem perder nem duplicar o dia", () => {
    // Nova York adianta o relógio em 08/03/2026: o dia local tem 23 horas.
    const NY = "America/New_York";
    const beforeShift = new Date("2026-03-08T10:00:00.000Z");

    const dayStart = startOfDay(beforeShift, NY);
    const nextStart = startOfNextDay(beforeShift, NY);
    const hours = (nextStart.getTime() - dayStart.getTime()) / 3_600_000;

    expect(dayKey(dayStart, NY)).toBe("2026-03-08");
    expect(dayKey(nextStart, NY)).toBe("2026-03-09");
    expect(hours).toBe(23);
  });

  it("início do mês respeita o fuso", () => {
    const instant = new Date("2026-07-15T12:00:00.000Z");

    expect(startOfMonth(instant, SP).toISOString()).toBe("2026-07-01T03:00:00.000Z");
  });
});

describe("DateRange", () => {
  it("é semiaberto: o instante final pertence ao próximo período", () => {
    const day = DateRange.day(new Date("2026-07-27T15:00:00.000Z"), SP);

    expect(day.contains(day.start)).toBe(true);
    expect(day.contains(day.end)).toBe(false);
  });

  it("o mês cobre exatamente 31 dias em julho", () => {
    const month = DateRange.month(new Date("2026-07-15T12:00:00.000Z"), SP);

    expect(month.durationMs / (24 * 3_600_000)).toBe(31);
  });

  it("deslocamento de 24h produz o dia anterior", () => {
    const today = DateRange.day(new Date("2026-07-27T15:00:00.000Z"), SP);
    const yesterday = today.shiftedBy(24 * 3_600_000);

    expect(dayKey(yesterday.start, SP)).toBe("2026-07-26");
  });

  it("fração decorrida é limitada entre 0 e 1", () => {
    const day = DateRange.day(new Date("2026-07-27T15:00:00.000Z"), SP);

    expect(day.elapsedFraction(new Date(day.start.getTime() - 1))).toBe(0);
    expect(day.elapsedFraction(new Date(day.end.getTime() + 1))).toBe(1);
    expect(day.elapsedFraction(new Date(day.start.getTime() + day.durationMs / 2))).toBe(0.5);
  });
});
