/**
 * Como cada canal chama as credenciais da aplicação.
 *
 * O armazenamento é o mesmo para todos, mas usar "Client ID" numa tela onde o
 * painel da Shopee diz "Partner ID" faz a pessoa procurar um campo que não
 * existe. O rótulo acompanha a documentação de quem vai preencher.
 */
export type CredentialLabels = {
  id: string;
  secret: string;
  /** Onde encontrar, no painel do próprio marketplace. */
  where: string;
};

const DEFAULT: CredentialLabels = {
  id: "Client ID",
  secret: "Client Secret",
  where: "no painel de desenvolvedor do marketplace",
};

const BY_MARKETPLACE: Record<string, CredentialLabels> = {
  MERCADO_LIVRE: {
    id: "Client ID",
    secret: "Client Secret",
    where: "em Aplicações no Mercado Livre Developers",
  },
  SHOPEE: {
    id: "Partner ID",
    secret: "Partner Key",
    where: "em App Management na Shopee Open Platform",
  },
};

export function credentialLabels(marketplaceId: string): CredentialLabels {
  return BY_MARKETPLACE[marketplaceId] ?? DEFAULT;
}
