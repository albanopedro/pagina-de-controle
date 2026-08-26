import type { MarketplaceId } from "@sld/domain";
import type { ProviderContext } from "./marketplace-provider";

export type MarketplaceConnection = ProviderContext & {
  companyId: string;
  marketplaceId: MarketplaceId;
  /** Fuso da empresa. "Hoje" é o hoje dela — uma venda às 22h em São Paulo já é
   *  do dia seguinte em UTC, e o faturamento do dia viraria na hora errada. */
  timeZone: string;
};

export interface ConnectionRepository {
  /** Resolve a conexão já com as credenciais descriptografadas. */
  findById(connectionId: string): Promise<MarketplaceConnection | undefined>;
  findByExternalAccount(
    marketplaceId: MarketplaceId,
    externalAccountId: string,
  ): Promise<MarketplaceConnection | undefined>;
}
