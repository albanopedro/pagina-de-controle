import { describe, expect, it } from "vitest";
import { DateRange } from "../value-objects/date-range";
import { Money } from "../value-objects/money";
import { compare } from "./comparison";
import { calculateGoalProgress } from "./goal-progress";
import { forecastRevenue } from "./revenue-forecast";
import { calculateAverageTicket, calculateAverageTimeBetweenSales } from "./sales-statistics";

const SP = "America/Sao_Paulo";

describe("progresso de meta", () => {
  it("calcula percentual e quanto falta", () => {
    const progress = calculateGoalProgress(Money.fromMajorUnit(327.09), Money.fromMajorUnit(1500));

    expect(progress.percentage.toFixed(1)).toBe("21.8");
    expect(progress.remaining.majorUnit).toBe(1172.91);
    expect(progress.reached).toBe(false);
  });

  it("meta superada não mostra falta negativa", () => {
    const progress = calculateGoalProgress(Money.fromMajorUnit(1800), Money.fromMajorUnit(1500));

    expect(progress.reached).toBe(true);
    expect(progress.remaining.isZero).toBe(true);
    expect(progress.percentage.value).toBe(120);
    expect(progress.percentage.capped).toBe(100);
  });

  it("meta zerada é meta inexistente, não meta batida", () => {
    const progress = calculateGoalProgress(Money.fromMajorUnit(100), Money.zero());

    expect(progress.percentage.value).toBe(0);
    expect(progress.reached).toBe(false);
    expect(progress.remaining.isZero).toBe(true);
  });
});

describe("ticket médio", () => {
  it("divide receita por pedidos", () => {
    expect(calculateAverageTicket(Money.fromMajorUnit(130), 5).majorUnit).toBe(26);
  });

  it("sem pedidos o ticket é zero", () => {
    expect(calculateAverageTicket(Money.fromMajorUnit(130), 0).isZero).toBe(true);
  });
});

describe("tempo médio entre vendas", () => {
  it("mede intervalos, não vendas", () => {
    const instants = [
      new Date("2026-07-27T12:00:00Z"),
      new Date("2026-07-27T12:10:00Z"),
      new Date("2026-07-27T12:30:00Z"),
    ];

    // 30 minutos decorridos, 2 intervalos → 15 minutos.
    expect(calculateAverageTimeBetweenSales(instants)).toBe(15 * 60_000);
  });

  it("ordena antes de medir", () => {
    const instants = [
      new Date("2026-07-27T12:30:00Z"),
      new Date("2026-07-27T12:00:00Z"),
      new Date("2026-07-27T12:10:00Z"),
    ];

    expect(calculateAverageTimeBetweenSales(instants)).toBe(15 * 60_000);
  });

  it("uma única venda não define intervalo", () => {
    expect(calculateAverageTimeBetweenSales([new Date()])).toBeUndefined();
    expect(calculateAverageTimeBetweenSales([])).toBeUndefined();
  });
});

describe("previsão de faturamento", () => {
  const day = DateRange.day(new Date("2026-07-27T15:00:00.000Z"), SP);

  it("extrapola linearmente pela fração decorrida", () => {
    const halfway = new Date(day.start.getTime() + day.durationMs / 2);
    const forecast = forecastRevenue(Money.fromMajorUnit(750), day, halfway);

    expect(forecast.projected.majorUnit).toBe(1500);
    expect(forecast.reliable).toBe(true);
  });

  it("marca como não confiável no começo do período", () => {
    const justStarted = new Date(day.start.getTime() + 5 * 60_000);
    const forecast = forecastRevenue(Money.fromMajorUnit(100), day, justStarted);

    expect(forecast.reliable).toBe(false);
    // Sem projetar: mostra o que existe, não R$ 28.800.
    expect(forecast.projected.majorUnit).toBe(100);
  });

  it("no fim do período a projeção é o próprio valor", () => {
    const forecast = forecastRevenue(Money.fromMajorUnit(1234.56), day, day.end);

    expect(forecast.projected.majorUnit).toBe(1234.56);
  });
});

describe("comparativo", () => {
  it("calcula variação e direção", () => {
    const result = compare(Money.fromMajorUnit(327.09), Money.fromMajorUnit(186.3));

    expect(result.direction).toBe("up");
    expect(result.changePercent?.toFixed(1)).toBe("75.6");
    expect(result.difference.majorUnit).toBe(140.79);
  });

  it("sem base de comparação não inventa percentual", () => {
    const result = compare(Money.fromMajorUnit(100), Money.zero());

    expect(result.changePercent).toBeUndefined();
    expect(result.direction).toBe("up");
  });

  it("queda é reportada como down", () => {
    const result = compare(Money.fromMajorUnit(50), Money.fromMajorUnit(200));

    expect(result.direction).toBe("down");
    expect(result.changePercent).toBe(-75);
  });
});
