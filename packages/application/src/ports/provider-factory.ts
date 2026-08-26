import type { MarketplaceId } from "@sld/domain";
import type { MarketplaceProvider } from "./marketplace-provider";

/**
 * Canal sem provider utilizável — sem implementação no código, ou sem
 * credencial configurada para a empresa.
 *
 * Vivia em `provider-registry`, junto de uma porta que a `ProviderFactory`
 * substituiu: a credencial deixou de ser da instalação e passou a ser da
 * empresa, e um `Map` montado no boot não expressa isso.
 */
export class UnknownProviderError extends Error {
  constructor(id: string) {
    super(`Marketplace sem provider disponível: ${id}`);
    this.name = "UnknownProviderError";
  }
}

/** Credenciais da aplicação registrada no marketplace. */
export type MarketplaceCredentials = {
  clientId: string;
  clientSecret: string;
};

export interface CredentialRepository {
  /** Credenciais próprias da empresa, se ela cadastrou alguma. */
  find(
    companyId: string,
    marketplaceId: MarketplaceId,
  ): Promise<MarketplaceCredentials | undefined>;
}

/**
 * Constrói providers já com as credenciais certas.
 *
 * Substitui o registro estático montado no boot porque a credencial deixou de
 * ser propriedade da instalação e passou a ser da empresa: cada cliente pode
 * registrar a própria aplicação no marketplace, e duas empresas na mesma
 * instalação podem usar aplicações diferentes.
 *
 * A resolução é assíncrona porque envolve ler e decifrar credencial — não dá
 * para fingir que é um `Map` em memória.
 */
export interface ProviderFactory {
  /**
   * Provider pronto para a empresa, ou `undefined` quando não há credencial —
   * nem da empresa, nem da plataforma.
   */
  forCompany(
    companyId: string,
    marketplaceId: MarketplaceId,
  ): Promise<MarketplaceProvider | undefined>;

  /** Canais que têm implementação no código, independente de credencial. */
  implemented(): MarketplaceId[];
}
