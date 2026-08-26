import type { MarketplaceId, Order, Product } from "@sld/domain";

/**
 * O que cada canal sabe fazer.
 *
 * Declarado como dado porque os três marketplaces iniciais entregam evento de
 * formas incompatíveis: Mercado Livre por webhook HTTP, Shopee por push
 * assinado, e a Amazon **sem webhook nenhum** — SP-API notifica por SQS. Uma
 * interface que assumisse push quebraria na terceira implementação.
 *
 * O motor de sincronização lê estas capacidades e escolhe a estratégia; o
 * provider não decide como é chamado.
 */
export type ProviderCapabilities = {
  /** Recebe notificação HTTP direta do marketplace. */
  webhooks: boolean;
  /** Notificações chegam por fila (Amazon SP-API). */
  sqs: boolean;
  /** Suporta varredura incremental por cursor. Sempre verdadeiro na prática: é o
   *  caminho de reconciliação quando um evento se perde. */
  polling: boolean;
  /** Expõe catálogo de anúncios. */
  catalog: boolean;
  /** Expõe estoque por anúncio. */
  stock: boolean;
};

/** Credenciais já descriptografadas, válidas para uma conexão. */
export type ProviderContext = {
  connectionId: string;
  externalAccountId: string;
  accessToken: string;
  /** Cursor da última sincronização bem-sucedida. */
  cursor?: string;
};

export type OAuthTokens = {
  accessToken: string;
  refreshToken?: string;
  expiresAt?: Date;
  scopes: string[];
  externalAccountId: string;
};

export type RefreshRequest = {
  refreshToken: string;
  externalAccountId: string;
};

export type AuthorizationRequest = {
  state: string;
  redirectUri: string;
};

export type CodeExchange = {
  code: string;
  redirectUri: string;
  /**
   * Conta identificada já no retorno do OAuth.
   *
   * A Shopee devolve `shop_id` no callback e exige o valor na troca do código;
   * o Mercado Livre descobre a conta só depois, ao ler o token. Por isso é
   * opcional: quem sabe, informa.
   */
  externalAccountId?: string;
  /** Verificador PKCE, quando o marketplace suporta. */
  codeVerifier?: string;
};

/** Requisição de webhook crua, antes de qualquer confiança. */
export type RawWebhook = {
  headers: Readonly<Record<string, string | string[] | undefined>>;
  /** Corpo **em bytes**: a assinatura é calculada sobre o texto original, e
   *  reserializar o JSON mudaria o resultado. */
  rawBody: Buffer;
  path: string;
};

export type WebhookVerification =
  { valid: true; externalEventId?: string } | { valid: false; reason: string };

/** O que o webhook diz que aconteceu. Note que muitos não trazem o dado — só a
 *  referência do recurso, que precisa ser buscada em seguida. */
export type MarketplaceEvent = {
  topic: string;
  externalAccountId: string;
  resource: OrderRef | { kind: "unknown"; raw: unknown };
};

export type OrderRef = { kind: "order"; externalId: string };

export type OrderPage = {
  orders: Order[];
  /** Cursor para a próxima página; ausente quando acabou. */
  nextCursor?: string;
};

/**
 * Contrato de um marketplace.
 *
 * Adicionar um canal novo é implementar esta interface e registrá-la. Domínio,
 * casos de uso, banco e frontend não mudam — é a tese central da arquitetura, e
 * o `FakeProvider` existe justamente para exercê-la desde o primeiro dia.
 */
export interface MarketplaceProvider {
  readonly id: MarketplaceId;
  readonly capabilities: ProviderCapabilities;

  // --- OAuth -------------------------------------------------------------
  buildAuthorizationUrl(request: AuthorizationRequest): string;
  exchangeCode(input: CodeExchange): Promise<OAuthTokens>;
  /**
   * Renova o acesso.
   *
   * Recebe a conexão inteira, e não só o refresh token, porque nem todo canal
   * consegue renovar com o token sozinho — a Shopee exige o `shop_id` junto.
   */
  refreshTokens(input: RefreshRequest): Promise<OAuthTokens>;

  // --- Entrada de eventos -------------------------------------------------
  verifyWebhook(raw: RawWebhook): WebhookVerification;
  parseWebhook(raw: RawWebhook): MarketplaceEvent[];

  // --- Leitura ------------------------------------------------------------
  fetchOrder(ref: OrderRef, context: ProviderContext): Promise<Order>;
  /** Varredura incremental. Base do backfill e da reconciliação. */
  listOrdersSince(since: Date, context: ProviderContext): Promise<OrderPage>;
  listProducts(context: ProviderContext): Promise<Product[]>;
}
