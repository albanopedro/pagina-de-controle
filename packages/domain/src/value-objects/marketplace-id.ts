import { InvariantViolationError } from "../errors/domain-error";

/**
 * Canais suportados. Espelha o enum do Prisma — adicionar um marketplace começa
 * aqui e termina numa implementação de `MarketplaceProvider`.
 */
export const MARKETPLACE_IDS = [
  "MERCADO_LIVRE",
  "SHOPEE",
  "AMAZON",
  "MAGALU",
  /** Gerador de vendas sintéticas para desenvolvimento e demonstração. */
  "FAKE",
] as const;

export type MarketplaceId = (typeof MARKETPLACE_IDS)[number];

const LABELS: Record<MarketplaceId, string> = {
  MERCADO_LIVRE: "Mercado Livre",
  SHOPEE: "Shopee",
  AMAZON: "Amazon",
  MAGALU: "Magalu",
  FAKE: "Simulador",
};

export function isMarketplaceId(value: string): value is MarketplaceId {
  return (MARKETPLACE_IDS as readonly string[]).includes(value);
}

export function toMarketplaceId(value: string): MarketplaceId {
  if (!isMarketplaceId(value)) {
    throw new InvariantViolationError("Marketplace desconhecido", { value });
  }
  return value;
}

export function marketplaceLabel(id: MarketplaceId): string {
  return LABELS[id];
}
