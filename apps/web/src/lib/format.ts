/**
 * Formatação para exibição.
 *
 * Instâncias de `Intl` são criadas uma vez **por combinação** e reaproveitadas:
 * numa TV que atualiza a cada venda, recriar formatadores a cada render é
 * desperdício visível no perfil. O cache é por chave porque moeda e fuso são
 * configuráveis pela empresa — fixá-los no módulo fazia a tela de Configurações
 * oferecer opções que a exibição ignorava.
 */

/** Padrões da empresa brasileira, que é o caso comum. */
export const DEFAULT_CURRENCY = "BRL";
export const DEFAULT_TIME_ZONE = "America/Sao_Paulo";

const currencyFormatters = new Map<string, Intl.NumberFormat>();
const compactFormatters = new Map<string, Intl.NumberFormat>();
const timeFormatters = new Map<string, Intl.DateTimeFormat>();

function currencyFormatter(code: string): Intl.NumberFormat {
  let formatter = currencyFormatters.get(code);
  if (!formatter) {
    formatter = new Intl.NumberFormat("pt-BR", {
      style: "currency",
      currency: code,
      minimumFractionDigits: 2,
    });
    currencyFormatters.set(code, formatter);
  }
  return formatter;
}

function compactFormatter(code: string): Intl.NumberFormat {
  let formatter = compactFormatters.get(code);
  if (!formatter) {
    formatter = new Intl.NumberFormat("pt-BR", {
      style: "currency",
      currency: code,
      notation: "compact",
      maximumFractionDigits: 1,
    });
    compactFormatters.set(code, formatter);
  }
  return formatter;
}

function timeFormatter(timeZone: string): Intl.DateTimeFormat {
  let formatter = timeFormatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("pt-BR", {
      hour: "2-digit",
      minute: "2-digit",
      timeZone,
    });
    timeFormatters.set(timeZone, formatter);
  }
  return formatter;
}

const integer = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 });

const percent = new Intl.NumberFormat("pt-BR", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

/** Centavos → "R$ 1.234,56". A entrada é sempre inteira; ver o VO `Money`. */
export function formatMoney(cents: number, currency: string = DEFAULT_CURRENCY): string {
  return currencyFormatter(currency).format(cents / 100);
}

/** Centavos → "R$ 1,2 mil". Para eixos de gráfico, onde espaço é escasso. */
export function formatMoneyCompact(cents: number, currency: string = DEFAULT_CURRENCY): string {
  return compactFormatter(currency).format(cents / 100);
}

export function formatInteger(value: number): string {
  return integer.format(value);
}

export function formatPercent(value: number): string {
  return `${percent.format(value)}%`;
}

/** Variação com sinal explícito: "+75,5%" comunica direção melhor que a cor sozinha. */
export function formatDelta(value: number | undefined): string {
  if (value === undefined) return "—";
  return `${value > 0 ? "+" : ""}${percent.format(value)}%`;
}

/**
 * Hora no fuso da empresa, não no do servidor nem no do aparelho.
 *
 * Numa TV o relógio é uma das duas provas de que a tela não travou — mostrar a
 * hora de São Paulo para uma empresa de Manaus torna a prova enganosa.
 */
export function formatTime(date: Date, timeZone: string = DEFAULT_TIME_ZONE): string {
  return timeFormatter(timeZone).format(date);
}

/** Milissegundos → "12 min", "1 h 05", "45 s". Usado no tempo entre vendas. */
export function formatDuration(ms: number | undefined): string {
  if (ms === undefined) return "—";

  const totalSeconds = Math.round(ms / 1000);
  if (totalSeconds < 60) return `${totalSeconds} s`;

  const minutes = Math.floor(totalSeconds / 60);
  if (minutes < 60) return `${minutes} min`;

  const hours = Math.floor(minutes / 60);
  return `${hours} h ${String(minutes % 60).padStart(2, "0")}`;
}

/** Data e hora curtas, no fuso do navegador. Usado em listas administrativas. */
export function formatDateTime(value: Date): string {
  return new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(value);
}

/**
 * Intervalo em linguagem de operação, não de engenharia.
 *
 * Numa TV, "8 min" comunica; "480000ms" ou "0.13h" não. Menos de duas vendas no
 * dia não tem intervalo a mostrar.
 */
export function formatInterval(ms: number | null): string {
  if (ms === null || ms <= 0) return "—";

  const minutes = Math.round(ms / 60_000);
  if (minutes < 1) return "<1 min";
  if (minutes < 60) return `${minutes} min`;

  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}
