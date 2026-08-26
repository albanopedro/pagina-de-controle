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
import { createHmac, timingSafeEqual } from "node:crypto";
import { toDomainOrder, toDomainProduct } from "./shopee.mapper";
import {
  SHOPEE_ORDER_PUSH_CODE,
  shopeeItemBaseInfoSchema,
  shopeeItemListSchema,
  shopeeOrderDetailSchema,
  shopeeOrderListSchema,
  shopeePushSchema,
  shopeeTokenResponseSchema,
} from "./shopee.types";

const LIVE_HOST = "https://partner.shopeemobile.com";
const SANDBOX_HOST = "https://partner.test-stable.shopeemobile.com";

/** A busca de pedidos aceita no máximo 15 dias por consulta. */
const MAX_WINDOW_MS = 15 * 24 * 60 * 60 * 1000;

/** `get_order_detail` aceita 50 códigos por chamada. */
const DETAIL_BATCH = 50;

const PAGE_SIZE = 50;

/**
 * Tetos de segurança para os laços de varredura.
 *
 * Não são limites de negócio: são o que impede uma conta grande — ou um `since`
 * distante, ou uma resposta que sempre diz "tem mais" — de prender o processo e
 * crescer em memória sem parar. Atingir o teto é sinal de que a varredura
 * precisa continuar noutra passagem, não de que acabou.
 */
const MAX_WINDOWS = 8;
const MAX_PAGES_PER_WINDOW = 40;

export class ShopeeApiError extends Error {
  constructor(
    readonly path: string,
    readonly code: string,
    message: string,
  ) {
    super(`Shopee respondeu "${code}" em ${path}: ${message}`);
    this.name = "ShopeeApiError";
  }
}

export type ShopeeOptions = {
  /** `partner_id` da aplicação — equivalente ao client id de um OAuth comum. */
  partnerId: string;
  /** `partner_key`, usado como segredo do HMAC. Nunca vai na requisição. */
  partnerKey: string;
  redirectUri: string;
  sandbox?: boolean;
  fetchImpl?: typeof fetch;
  /** Injetável para teste: congela o instante que entra na assinatura. */
  now?: () => number;
};

/**
 * Integração com a Shopee Open Platform v2.
 *
 * Três diferenças em relação ao Mercado Livre moldam esta implementação:
 *
 * 1. **Tudo é assinado.** Cada chamada leva um HMAC-SHA256 sobre a concatenação
 *    de partner id, caminho, timestamp e — quando autenticada — token e loja.
 *    O `partner_key` nunca trafega.
 *
 * 2. **O token é por loja.** A autorização devolve `shop_id_list`, e uma mesma
 *    aplicação pode acabar com várias lojas. Conectamos a primeira e deixamos
 *    as demais para uma conexão nova, em vez de misturar faturamento.
 *
 * 3. **A janela de busca é limitada a 15 dias.** Um backfill de 30 dias precisa
 *    de duas passagens, o que é feito em `listOrdersSince`.
 *
 * Escrito contra a documentação pública. **Nunca executado contra a API real** —
 * o mapeamento de status e de valores é a parte mais provável de precisar
 * ajuste no primeiro contato com uma loja de verdade.
 */
export class ShopeeProvider implements MarketplaceProvider {
  readonly id: MarketplaceId = "SHOPEE";

  readonly capabilities: ProviderCapabilities = {
    webhooks: true,
    sqs: false,
    polling: true,
    catalog: true,
    stock: true,
  };

  private readonly fetch: typeof fetch;
  private readonly now: () => number;
  private readonly host: string;

  constructor(private readonly options: ShopeeOptions) {
    this.fetch = options.fetchImpl ?? globalThis.fetch;
    this.now = options.now ?? Date.now;
    this.host = options.sandbox ? SANDBOX_HOST : LIVE_HOST;
  }

  // --- Assinatura ----------------------------------------------------------

  private sign(base: string): string {
    return createHmac("sha256", this.options.partnerKey).update(base).digest("hex");
  }

  private timestamp(): number {
    return Math.floor(this.now() / 1000);
  }

  /** Chamada pública: a base é `partner_id + path + timestamp`. */
  private publicParams(path: string): URLSearchParams {
    const timestamp = this.timestamp();

    return new URLSearchParams({
      partner_id: this.options.partnerId,
      timestamp: String(timestamp),
      sign: this.sign(`${this.options.partnerId}${path}${timestamp}`),
    });
  }

  /** Chamada autenticada: a base acrescenta token e loja. */
  private shopParams(path: string, context: ProviderContext): URLSearchParams {
    const timestamp = this.timestamp();
    const shopId = context.externalAccountId;

    const base = `${this.options.partnerId}${path}${timestamp}${context.accessToken}${shopId}`;

    return new URLSearchParams({
      partner_id: this.options.partnerId,
      timestamp: String(timestamp),
      access_token: context.accessToken,
      shop_id: shopId,
      sign: this.sign(base),
    });
  }

  // --- OAuth ---------------------------------------------------------------

  /**
   * A Shopee não tem `state`: ela devolve apenas `code` e `shop_id`.
   *
   * Levamos o nosso `state` dentro do próprio `redirect`, como query — é o que
   * permite ao callback identificar quem iniciou o fluxo e barrar CSRF.
   */
  buildAuthorizationUrl({ state, redirectUri }: AuthorizationRequest): string {
    const path = "/api/v2/shop/auth_partner";
    const params = this.publicParams(path);

    const redirect = new URL(redirectUri);
    redirect.searchParams.set("state", state);
    params.set("redirect", redirect.toString());

    return `${this.host}${path}?${params.toString()}`;
  }

  async exchangeCode({ code, externalAccountId }: CodeExchange): Promise<OAuthTokens> {
    const shopId = externalAccountId;

    if (!shopId) {
      throw new ShopeeApiError("/api/v2/auth/token/get", "missing_shop_id", "callback sem shop_id");
    }

    return this.requestTokens("/api/v2/auth/token/get", {
      code,
      shop_id: Number(shopId),
      partner_id: Number(this.options.partnerId),
    });
  }

  /**
   * A Shopee exige a loja no refresh, então o token de atualização sozinho não
   * basta. Quem chama guarda a loja em `externalAccountId`.
   */
  async refreshTokens({ refreshToken, externalAccountId }: RefreshRequest): Promise<OAuthTokens> {
    if (!externalAccountId) {
      throw new ShopeeApiError(
        "/api/v2/auth/access_token/get",
        "missing_shop_id",
        "refresh exige o shop_id da conexão",
      );
    }

    return this.requestTokens("/api/v2/auth/access_token/get", {
      refresh_token: refreshToken,
      shop_id: Number(externalAccountId),
      partner_id: Number(this.options.partnerId),
    });
  }

  private async requestTokens(path: string, body: Record<string, unknown>): Promise<OAuthTokens> {
    const response = await this.fetch(`${this.host}${path}?${this.publicParams(path).toString()}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });

    const payload = shopeeTokenResponseSchema.parse(await response.json());

    if (payload.error) {
      throw new ShopeeApiError(path, payload.error, payload.message ?? "");
    }
    if (!payload.access_token) {
      throw new ShopeeApiError(path, "empty_token", "resposta sem access_token");
    }

    const shopId = payload.shop_id_list?.[0] ?? body["shop_id"];

    return {
      accessToken: payload.access_token,
      ...(payload.refresh_token ? { refreshToken: payload.refresh_token } : {}),
      ...(payload.expire_in ? { expiresAt: new Date(this.now() + payload.expire_in * 1000) } : {}),
      scopes: [],
      externalAccountId: String(shopId ?? ""),
    };
  }

  // --- Webhook -------------------------------------------------------------

  /**
   * A assinatura do push é HMAC sobre `url|corpo`.
   *
   * A comparação é em tempo constante: comparar hash com `===` vaza, pelo tempo
   * de resposta, quantos bytes iniciais um atacante acertou.
   */
  verifyWebhook(raw: RawWebhook): WebhookVerification {
    const header = raw.headers["authorization"];
    const received = Array.isArray(header) ? header[0] : header;

    if (!received) return { valid: false, reason: "assinatura ausente" };

    const url = `${this.options.redirectUri.replace(/\/callback$/, "")}${raw.path}`;
    const expected = this.sign(`${url}|${raw.rawBody.toString("utf8")}`);

    const a = Buffer.from(expected, "utf8");
    const b = Buffer.from(received, "utf8");

    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      return { valid: false, reason: "assinatura não confere" };
    }

    // A Shopee não envia identificador de evento; a idempotência fica por conta
    // da restrição única em (connectionId, externalId) do pedido.
    return { valid: true };
  }

  parseWebhook(raw: RawWebhook): MarketplaceEvent[] {
    const parsed = shopeePushSchema.safeParse(JSON.parse(raw.rawBody.toString("utf8")));

    if (!parsed.success) return [];

    const push = parsed.data;
    const orderSn = push.data?.ordersn;

    // Só atualização de pedido interessa: os demais códigos são banner, chat e
    // afins, que não movem faturamento.
    if (push.code !== SHOPEE_ORDER_PUSH_CODE || !orderSn) return [];

    return [
      {
        topic: "order_status",
        externalAccountId: String(push.shop_id ?? ""),
        resource: { kind: "order", externalId: orderSn },
      },
    ];
  }

  // --- Leitura -------------------------------------------------------------

  async fetchOrder(ref: OrderRef, context: ProviderContext): Promise<Order> {
    const orders = await this.fetchOrderDetails([ref.externalId], context);
    const order = orders[0];

    if (!order) {
      throw new ShopeeApiError("/api/v2/order/get_order_detail", "not_found", ref.externalId);
    }

    return order;
  }

  /**
   * Varredura em duas etapas, como a API exige: primeiro os códigos, depois os
   * detalhes em lotes de 50. Uma chamada por pedido estouraria a cota.
   */
  async listOrdersSince(since: Date, context: ProviderContext): Promise<OrderPage> {
    const orders: Order[] = [];
    const now = this.now();

    // O cursor é o instante de onde retomar, e não um token opaco: a Shopee
    // pagina por janela de tempo, não por posição global.
    const start = Number(context.cursor ?? since.getTime());
    let from = Number.isFinite(start) ? start : since.getTime();
    let windows = 0;

    // Janelas de 15 dias, que é o teto da API.
    for (; from < now && windows < MAX_WINDOWS; from += MAX_WINDOW_MS, windows += 1) {
      const to = Math.min(from + MAX_WINDOW_MS, now);
      const codes = await this.listOrderCodes(from, to, context);

      for (let index = 0; index < codes.length; index += DETAIL_BATCH) {
        orders.push(
          ...(await this.fetchOrderDetails(codes.slice(index, index + DETAIL_BATCH), context)),
        );
      }
    }

    orders.sort((a, b) => a.placedAt.getTime() - b.placedAt.getTime());

    // Devolve por onde continuar em vez de varrer tudo numa chamada só. Sem
    // isto, um backfill longo carregava a conta inteira na memória e não tinha
    // ponto de retomada se falhasse no meio.
    return { orders, ...(from < now ? { nextCursor: String(from) } : {}) };
  }

  private async listOrderCodes(
    fromMs: number,
    toMs: number,
    context: ProviderContext,
  ): Promise<string[]> {
    const path = "/api/v2/order/get_order_list";
    const codes: string[] = [];
    let cursor = "";

    for (let page = 0; page < MAX_PAGES_PER_WINDOW; page += 1) {
      const params = this.shopParams(path, context);
      params.set("time_range_field", "create_time");
      params.set("time_from", String(Math.floor(fromMs / 1000)));
      params.set("time_to", String(Math.floor(toMs / 1000)));
      params.set("page_size", String(PAGE_SIZE));
      if (cursor) params.set("cursor", cursor);

      const payload = shopeeOrderListSchema.parse(await this.get(path, params));
      if (payload.error) throw new ShopeeApiError(path, payload.error, payload.message ?? "");

      codes.push(...(payload.response?.order_list ?? []).map((order) => order.order_sn));

      if (!payload.response?.more || !payload.response.next_cursor) break;
      cursor = payload.response.next_cursor;
    }

    return codes;
  }

  private async fetchOrderDetails(
    orderCodes: string[],
    context: ProviderContext,
  ): Promise<Order[]> {
    if (orderCodes.length === 0) return [];

    const path = "/api/v2/order/get_order_detail";
    const params = this.shopParams(path, context);
    params.set("order_sn_list", orderCodes.join(","));
    params.set(
      "response_optional_fields",
      "buyer_user_id,buyer_username,item_list,pay_time,total_amount",
    );

    const payload = shopeeOrderDetailSchema.parse(await this.get(path, params));
    if (payload.error) throw new ShopeeApiError(path, payload.error, payload.message ?? "");

    return (payload.response?.order_list ?? []).map(toDomainOrder);
  }

  async listProducts(context: ProviderContext): Promise<Product[]> {
    const itemIds = await this.listItemIds(context);
    const products: Product[] = [];

    for (let index = 0; index < itemIds.length; index += DETAIL_BATCH) {
      const path = "/api/v2/product/get_item_base_info";
      const params = this.shopParams(path, context);
      params.set("item_id_list", itemIds.slice(index, index + DETAIL_BATCH).join(","));

      const payload = shopeeItemBaseInfoSchema.parse(await this.get(path, params));
      if (payload.error) throw new ShopeeApiError(path, payload.error, payload.message ?? "");

      products.push(...(payload.response?.item_list ?? []).map(toDomainProduct));
    }

    return products;
  }

  private async listItemIds(context: ProviderContext): Promise<number[]> {
    const path = "/api/v2/product/get_item_list";
    const ids: number[] = [];
    let offset = 0;

    for (let page = 0; page < MAX_PAGES_PER_WINDOW; page += 1) {
      const params = this.shopParams(path, context);
      params.set("offset", String(offset));
      params.set("page_size", String(PAGE_SIZE));
      params.set("item_status", "NORMAL");

      const payload = shopeeItemListSchema.parse(await this.get(path, params));
      if (payload.error) throw new ShopeeApiError(path, payload.error, payload.message ?? "");

      ids.push(...(payload.response?.item ?? []).map((item) => item.item_id));

      if (!payload.response?.has_next_page) break;
      offset = payload.response.next_offset ?? offset + PAGE_SIZE;
    }

    return ids;
  }

  private async get(path: string, params: URLSearchParams): Promise<unknown> {
    const response = await this.fetch(`${this.host}${path}?${params.toString()}`, {
      headers: { accept: "application/json" },
    });

    if (!response.ok) {
      throw new ShopeeApiError(path, String(response.status), await response.text());
    }

    return response.json();
  }
}
