/**
 * Conversão entre os centavos inteiros do domínio e o `Decimal(14,2)` do banco.
 *
 * Vive num lugar só porque estava em três, com uma das cópias passando por
 * float (`(cents / 100).toFixed(2)`) — exatamente o que o value object `Money`
 * existe para impedir. Divergência silenciosa de arredondamento em valor
 * monetário é o tipo de defeito que só aparece na conferência do cliente.
 */

/** Centavos → `"1234.56"`, por aritmética inteira. */
export function toDecimal(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  const absolute = Math.abs(cents);
  return `${sign}${Math.floor(absolute / 100)}.${String(absolute % 100).padStart(2, "0")}`;
}

/** `Decimal(14,2)` do Prisma → centavos inteiros. */
export function toCents(value: unknown): number {
  return Math.round(Number(value) * 100);
}
