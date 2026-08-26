import { InvariantViolationError } from "../errors/domain-error";

/**
 * "Hoje" é o hoje da empresa, não o do servidor. Uma venda às 22h em São Paulo
 * já é do dia seguinte em UTC — sem isto o faturamento do dia vira no horário errado.
 *
 * Implementado sobre `Intl` (ECMA-402), sem biblioteca: o domínio não importa nada.
 */

type DateParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
};

function partsInTimeZone(instant: Date, timeZone: string): DateParts {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour12: false,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });

  const parts: Record<string, number> = {};
  for (const { type, value } of formatter.formatToParts(instant)) {
    if (type !== "literal") parts[type] = Number(value);
  }

  return {
    year: parts["year"] ?? 0,
    month: parts["month"] ?? 1,
    day: parts["day"] ?? 1,
    // `hour12: false` produz 24 à meia-noite em alguns runtimes.
    hour: (parts["hour"] ?? 0) % 24,
    minute: parts["minute"] ?? 0,
    second: parts["second"] ?? 0,
  };
}

/** Deslocamento do fuso, em milissegundos, no instante dado. */
function offsetMs(instant: Date, timeZone: string): number {
  const p = partsInTimeZone(instant, timeZone);
  const asIfUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asIfUtc - Math.floor(instant.getTime() / 1000) * 1000;
}

export function assertValidTimeZone(timeZone: string): void {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
  } catch {
    throw new InvariantViolationError("Fuso horário inválido", { timeZone });
  }
}

/** Chave `YYYY-MM-DD` do dia local — usada como chave de métrica no Redis. */
export function dayKey(instant: Date, timeZone: string): string {
  const { year, month, day } = partsInTimeZone(instant, timeZone);
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** Hora local da empresa (0–23). Base do gráfico de vendas por hora. */
export function hourOfDay(instant: Date, timeZone: string): number {
  assertValidTimeZone(timeZone);
  return partsInTimeZone(instant, timeZone).hour;
}

/**
 * Instante UTC correspondente à meia-noite local do dia que contém `instant`.
 *
 * O segundo cálculo corrige a virada de horário de verão: o deslocamento no
 * início do dia pode diferir do deslocamento no momento consultado.
 */
export function startOfDay(instant: Date, timeZone: string): Date {
  const { year, month, day } = partsInTimeZone(instant, timeZone);
  const naiveUtc = Date.UTC(year, month - 1, day);

  const firstGuess = new Date(naiveUtc - offsetMs(new Date(naiveUtc), timeZone));
  return new Date(naiveUtc - offsetMs(firstGuess, timeZone));
}

export function startOfNextDay(instant: Date, timeZone: string): Date {
  const dayStart = startOfDay(instant, timeZone);
  // 26h à frente cai com folga dentro do dia seguinte, mesmo com DST de ±1h.
  return startOfDay(new Date(dayStart.getTime() + 26 * 60 * 60 * 1000), timeZone);
}

export function startOfMonth(instant: Date, timeZone: string): Date {
  const { year, month } = partsInTimeZone(instant, timeZone);
  const naiveUtc = Date.UTC(year, month - 1, 1);

  const firstGuess = new Date(naiveUtc - offsetMs(new Date(naiveUtc), timeZone));
  return new Date(naiveUtc - offsetMs(firstGuess, timeZone));
}
