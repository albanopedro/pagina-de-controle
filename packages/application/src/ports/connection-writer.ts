import type { MarketplaceId } from "@sld/domain";
import type { OAuthTokens } from "./marketplace-provider";

export type ExpiringConnection = {
  connectionId: string;
  companyId: string;
  marketplaceId: MarketplaceId;
  refreshToken: string;
  /** Conta no marketplace. A Shopee exige a loja junto do refresh token. */
  externalAccountId: string;
};

/**
 * Escrita de conexões — separada da leitura porque quem ingere venda só precisa
 * ler, e conceder escrita a esse caminho ampliaria a superfície sem necessidade.
 */
export interface ConnectionWriter {
  findExpiring(within: Date): Promise<ExpiringConnection[]>;
  saveTokens(connectionId: string, tokens: OAuthTokens): Promise<void>;
  markError(connectionId: string, reason: string): Promise<void>;
}

/**
 * Exclusão mútua por chave.
 *
 * Existe como porta porque a regra que depende dela é de aplicação — renovar uma
 * conexão só uma vez por vez —, enquanto a implementação é infraestrutura.
 */
export interface Lock {
  runExclusive<T>(key: string, ttlMs: number, fn: () => Promise<T>): Promise<T | undefined>;
}
