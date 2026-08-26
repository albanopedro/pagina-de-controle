import type {
  AuthorizationRequest,
  CodeExchange,
  MarketplaceEvent,
  MarketplaceProvider,
  OAuthTokens,
  OrderPage,
  OrderRef,
  ProviderCapabilities,
  ProviderContext,
  RawWebhook,
  RefreshRequest,
  WebhookVerification,
} from "@sld/application";
import type { MarketplaceId, Order, Product } from "@sld/domain";
import { toDomainOrder, toDomainProduct } from "./mercado-livre.mapper";
import {
  mlItemsResponseSchema,
  mlNotificationSchema,
  mlOrderSchema,
  mlOrderSearchSchema,
  mlTokenResponseSchema,
  mlUserItemsSearchSchema,
} from "./mercado-livre.types";

const AUTH_HOST = "https://auth.mercadolivre.com.br";
const API_HOST = "https://api.mercadolibre.com";

/** O ML pagina em 50 por vez nas buscas de pedidos. */
const PAGE_SIZE = 50;

export class MercadoLivreApiError extends Error {
  constructor(
    readonly status: number,
    readonly path: string,
    body: string,
  ) {
    super(`Mercado Livre respondeu ${status} em ${path}: ${body.slice(0, 300)}`);
    this.name = "MercadoLivreApiError";
  }
}

export type MercadoLivreOptions = {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  /** Injetável para teste; em produção é o `fetch` global. */
  fetchImpl?: typeof fetch;
};

/**
 * Integração com o Mercado Livre.
 *
 * Dois detalhes da plataforma moldam esta implementação:
 *
 * 1. **A notificação não traz o pedido.** Chega `{ topic, resource, user_id }`,
 *    e é preciso chamar a API para saber o que foi vendido. Por isso
 *    `parseWebhook` devolve só a referência.
 *
 * 2. **O refresh token é de uso único.** Cada refresh invalida o anterior e
 *    devolve um novo. Dois refreshes concorrentes derrubam a conexão — daí o
 *    lock distribuído em quem chama `refreshTokens`.
 */
export class MercadoLivreProvider implements MarketplaceProvider {
  readonly id: MarketplaceId = "MERCADO_LIVRE";

  readonly capabilities: ProviderCapabilities = {
    webhooks: true,
    sqs: false,
    polling: true,
    catalog: true,
    stock: true,
  };

  private readonly fetch: typeof fetch;

  constructor(private readonly options: MercadoLivreOptions) {
    this.fetch = options.fetchImpl ?? globalThis.fetch;
  }

  // --- OAuth ---------------------------------------------------------------

  buildAuthorizationUrl({ state, redirectUri }: AuthorizationRequest): string {
    const url = new URL("/authorization", AUTH_HOST);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("client_id", this.options.clientId);
    url.searchParams.set("redirect_uri", redirectUri);
    url.searchParams.set("state", state);
    return url.toString();
  }

  async exchangeCode({ code, redirectUri }: CodeExchange): Promise<OAuthTokens> {
    return this.requestTokens({
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri,
    });
  }

  async refreshTokens({ refreshToken }: RefreshRequest): Promise<OAuthTokens> {
    return this.requestTokens({ grant_type: "refresh_token", refresh_token: refreshToken });
  }

  private async requestTokens(params: Record<string, string>): Promise<OAuthTokens> {
    const body = new URLSearchParams({
      client_id: this.options.clientId,
      client_secret: this.options.clientSecret,
      ...params,
    });

    const response = await this.fetch(`${API_HOST}/oauth/token`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
      body,
    });

    if (!response.ok) {
      throw new MercadoLivreApiError(response.status, "/oauth/token", await response.text());
    }

    const parsed = mlTokenResponseSchema.parse(await response.json());

    return {
      accessToken: parsed.access_token,
      ...(parsed.refresh_token ? { refreshToken: parsed.refresh_token } : {}),
      expiresAt: new Date(Date.now() + parsed.expires_in * 1000),
      scopes: parsed.scope?.split(" ").filter(Boolean) ?? [],
      externalAccountId: String(parsed.user_id),
    };
  }

  // --- Webhook -------------------------------------------------------------

  /**
   * O Mercado Livre **não assina** as notificações — a orientação oficial é
   * restringir por IP de origem, o que pertence à borda (proxy/firewall), não à
   * aplicação.
   *
   * O que dá para verificar aqui é que a notificação é destinada a esta
   * aplicação. A garantia real vem depois: o recurso é buscado com o nosso
   * próprio token, então uma notificação forjada no máximo nos faz reler um
   * pedido que já é nosso — operação idempotente e inofensiva.
   */
  verifyWebhook(raw: RawWebhook): WebhookVerification {
    const parsed = mlNotificationSchema.safeParse(safeJson(raw.rawBody));

    if (!parsed.success) return { valid: false, reason: "payload fora do formato esperado" };

    const applicationId = parsed.data.application_id;
    if (applicationId !== undefined && String(applicationId) !== this.options.clientId) {
      return { valid: false, reason: "notificação destinada a outra aplicação" };
    }

    const eventId = parsed.data._id;
    return { valid: true, ...(eventId ? { externalEventId: eventId } : {}) };
  }

  parseWebhook(raw: RawWebhook): MarketplaceEvent[] {
    const parsed = mlNotificationSchema.safeParse(safeJson(raw.rawBody));
    if (!parsed.success) return [];

    const { topic, resource, user_id } = parsed.data;
    const externalAccountId = String(user_id);

    // Só pedidos interessam por ora; `items` e `questions` entram com o
    // catálogo, e ignorar o resto é melhor que enfileirar trabalho inútil.
    if (!topic.startsWith("orders")) {
      return [{ topic, externalAccountId, resource: { kind: "unknown", raw: resource } }];
    }

    const externalId = resource.split("/").filter(Boolean).pop();
    if (!externalId) return [];

    return [{ topic, externalAccountId, resource: { kind: "order", externalId } }];
  }

  // --- Leitura -------------------------------------------------------------

  async fetchOrder(ref: OrderRef, context: ProviderContext): Promise<Order> {
    const raw = await this.get(`/orders/${ref.externalId}`, context);
    return toDomainOrder(mlOrderSchema.parse(raw));
  }

  async listOrdersSince(since: Date, context: ProviderContext): Promise<OrderPage> {
    const offset = Number(context.cursor ?? 0);

    const query = new URLSearchParams({
      seller: context.externalAccountId,
      "order.date_last_updated.from": since.toISOString(),
      sort: "date_asc",
      offset: String(offset),
      limit: String(PAGE_SIZE),
    });

    const raw = await this.get(`/orders/search?${query.toString()}`, context);
    const parsed = mlOrderSearchSchema.parse(raw);

    const orders = parsed.results.map(toDomainOrder);
    const total = parsed.paging?.total ?? orders.length;
    const consumed = offset + orders.length;

    return {
      orders,
      ...(consumed < total && orders.length > 0 ? { nextCursor: String(consumed) } : {}),
    };
  }

  async listProducts(context: ProviderContext): Promise<Product[]> {
    const search = mlUserItemsSearchSchema.parse(
      await this.get(`/users/${context.externalAccountId}/items/search?limit=100`, context),
    );

    if (search.results.length === 0) return [];

    const products: Product[] = [];

    // A API aceita no máximo 20 ids por chamada em `/items`.
    for (let index = 0; index < search.results.length; index += 20) {
      const ids = search.results.slice(index, index + 20).join(",");
      const batch = mlItemsResponseSchema.parse(await this.get(`/items?ids=${ids}`, context));

      for (const entry of batch) {
        if (entry.code !== 200) continue;

        const item = entry.body;
        if (!item.id || !item.title || item.price === undefined) continue;

        products.push(
          toDomainProduct({
            id: item.id,
            title: item.title,
            price: item.price,
            available_quantity: item.available_quantity ?? 0,
            seller_custom_field: item.seller_custom_field ?? null,
            category_id: item.category_id ?? null,
            thumbnail: item.thumbnail ?? null,
          }),
        );
      }
    }

    return products;
  }

  private async get(path: string, context: ProviderContext): Promise<unknown> {
    const response = await this.fetch(`${API_HOST}${path}`, {
      headers: {
        authorization: `Bearer ${context.accessToken}`,
        accept: "application/json",
      },
    });

    if (!response.ok) {
      throw new MercadoLivreApiError(response.status, path, await response.text());
    }

    return response.json();
  }
}

function safeJson(body: Buffer): unknown {
  try {
    return JSON.parse(body.toString("utf8"));
  } catch {
    return undefined;
  }
}
