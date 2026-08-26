import type {
  CredentialRepository,
  MarketplaceCredentials,
  MarketplaceProvider,
  ProviderFactory,
} from "@sld/application";
import type { MarketplaceId } from "@sld/domain";
import { FakeProvider } from "./fake/fake-provider";
import { MercadoLivreProvider } from "./mercado-livre/mercado-livre.provider";
import { ShopeeProvider } from "./shopee/shopee.provider";

/** Constrói um provider a partir de credenciais já resolvidas. */
type Builder = (credentials: MarketplaceCredentials, callbackUrl: string) => MarketplaceProvider;

const BUILDERS: Partial<Record<MarketplaceId, Builder>> = {
  MERCADO_LIVRE: (credentials, redirectUri) =>
    new MercadoLivreProvider({
      clientId: credentials.clientId,
      clientSecret: credentials.clientSecret,
      redirectUri,
    }),

  // A Shopee chama de partner id/key o que os outros chamam de client id/secret.
  // O armazenamento é o mesmo; só o rótulo da tela muda.
  SHOPEE: (credentials, redirectUri) =>
    new ShopeeProvider({
      partnerId: credentials.clientId,
      partnerKey: credentials.clientSecret,
      redirectUri,
    }),
};

export type ProviderFactoryOptions = {
  credentials: CredentialRepository;
  /** Credenciais da plataforma, do ambiente. Usadas quando a empresa não tem as suas. */
  fallback: Partial<Record<MarketplaceId, MarketplaceCredentials>>;
  /** Monta a URL de retorno do OAuth para um canal. */
  callbackUrl: (marketplaceId: MarketplaceId) => string;
};

/**
 * Resolve o provider de cada empresa.
 *
 * A ordem de resolução é deliberada: **credencial da empresa primeiro**, depois
 * a da plataforma. Assim um cliente com aplicação própria no marketplace usa a
 * dele, e quem não quer se envolver com isso usa a nossa — sem que nenhum dos
 * dois precise saber que o outro caso existe.
 *
 * O simulador não passa por credencial nenhuma: ele existe justamente para
 * funcionar sem configuração.
 */
export class CredentialAwareProviderFactory implements ProviderFactory {
  private readonly fake = new FakeProvider();

  constructor(private readonly options: ProviderFactoryOptions) {}

  implemented(): MarketplaceId[] {
    return ["FAKE", ...(Object.keys(BUILDERS) as MarketplaceId[])];
  }

  async forCompany(
    companyId: string,
    marketplaceId: MarketplaceId,
  ): Promise<MarketplaceProvider | undefined> {
    if (marketplaceId === "FAKE") return this.fake;

    const build = BUILDERS[marketplaceId];
    if (!build) return undefined;

    const credentials = await this.resolve(companyId, marketplaceId);
    if (!credentials) return undefined;

    return build(credentials, this.options.callbackUrl(marketplaceId));
  }

  /** De onde vem a credencial de uma empresa para um canal, e nesta ordem. */
  async resolve(
    companyId: string,
    marketplaceId: MarketplaceId,
  ): Promise<MarketplaceCredentials | undefined> {
    const own = await this.options.credentials.find(companyId, marketplaceId);
    return own ?? this.options.fallback[marketplaceId];
  }

  /** A tela precisa saber se o canal está utilizável, e de onde vem a credencial. */
  async originFor(
    companyId: string,
    marketplaceId: MarketplaceId,
  ): Promise<"company" | "platform" | "none"> {
    if (marketplaceId === "FAKE") return "platform";
    if (!BUILDERS[marketplaceId]) return "none";

    if (await this.options.credentials.find(companyId, marketplaceId)) return "company";
    return this.options.fallback[marketplaceId] ? "platform" : "none";
  }
}
