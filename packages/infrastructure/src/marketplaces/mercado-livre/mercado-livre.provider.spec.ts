import { describe, expect, it, vi } from "vitest";
import { MercadoLivreApiError, MercadoLivreProvider } from "./mercado-livre.provider";

/**
 * Testes com HTTP mockado.
 *
 * Os payloads reproduzem o formato documentado da API do Mercado Livre. Isso
 * prova o mapeamento e o tratamento de erro, mas **não** substitui uma execução
 * contra conta real — divergências de campo só aparecem lá.
 */

const CONTEXT = {
  connectionId: "conn-1",
  externalAccountId: "123456789",
  accessToken: "APP_USR-token",
};

const ML_ORDER = {
  id: 2000003508897105,
  status: "paid",
  date_created: "2026-07-27T12:34:56.000-03:00",
  date_closed: "2026-07-27T12:40:00.000-03:00",
  total_amount: 188.4,
  currency_id: "BRL",
  order_items: [
    {
      item: {
        id: "MLB1234567890",
        title: "Trava Azul Engate Rápido 1/2",
        seller_sku: "TRV-AZ-12",
        category_id: "MLB1234",
      },
      quantity: 2,
      unit_price: 94.2,
      sale_fee: 12.5,
    },
  ],
  buyer: { id: 987654321 },
  shipping: { cost: 19.9 },
};

function providerWith(handler: (url: string, init?: RequestInit) => Response) {
  const fetchImpl = vi.fn(async (input: string | URL | Request, init?: RequestInit) =>
    Promise.resolve(handler(String(input), init)),
  );

  const provider = new MercadoLivreProvider({
    clientId: "1234",
    clientSecret: "segredo",
    redirectUri: "http://localhost:3333/oauth/mercado-livre/callback",
    fetchImpl: fetchImpl as unknown as typeof fetch,
  });

  return { provider, fetchImpl };
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const webhook = (body: unknown) => ({
  headers: {},
  rawBody: Buffer.from(JSON.stringify(body)),
  path: "/webhooks/mercado-livre",
});

describe("MercadoLivreProvider · OAuth", () => {
  it("monta a URL de autorização no domínio brasileiro", () => {
    const { provider } = providerWith(() => json({}));
    const url = new URL(
      provider.buildAuthorizationUrl({
        state: "estado-123",
        redirectUri: "http://localhost:3333/cb",
      }),
    );

    expect(url.origin).toBe("https://auth.mercadolivre.com.br");
    expect(url.searchParams.get("response_type")).toBe("code");
    expect(url.searchParams.get("client_id")).toBe("1234");
    expect(url.searchParams.get("state")).toBe("estado-123");
    expect(url.searchParams.get("redirect_uri")).toBe("http://localhost:3333/cb");
  });

  it("troca o código por tokens e devolve a conta do vendedor", async () => {
    const { provider, fetchImpl } = providerWith(() =>
      json({
        access_token: "APP_USR-abc",
        refresh_token: "TG-refresh",
        expires_in: 21_600,
        scope: "offline_access read write",
        user_id: 123456789,
      }),
    );

    const tokens = await provider.exchangeCode({ code: "TG-code", redirectUri: "http://cb" });

    expect(tokens.accessToken).toBe("APP_USR-abc");
    expect(tokens.refreshToken).toBe("TG-refresh");
    expect(tokens.externalAccountId).toBe("123456789");
    expect(tokens.scopes).toEqual(["offline_access", "read", "write"]);
    expect(tokens.expiresAt?.getTime()).toBeGreaterThan(Date.now());

    const [, init] = fetchImpl.mock.calls[0] ?? [];
    const body = (init?.body as URLSearchParams).toString();
    expect(body).toContain("grant_type=authorization_code");
    expect(body).toContain("client_secret=segredo");
  });

  it("o refresh devolve um refresh token novo — o anterior morre", async () => {
    const { provider, fetchImpl } = providerWith(() =>
      json({
        access_token: "APP_USR-novo",
        refresh_token: "TG-refresh-2",
        expires_in: 21_600,
        user_id: 123456789,
      }),
    );

    const tokens = await provider.refreshTokens({
      refreshToken: "TG-refresh-1",
      externalAccountId: "123456789",
    });

    // É o que obriga o lock distribuído: dois refreshes concorrentes com o mesmo
    // token de entrada invalidam a conexão.
    expect(tokens.refreshToken).toBe("TG-refresh-2");
    expect((fetchImpl.mock.calls[0]?.[1]?.body as URLSearchParams).toString()).toContain(
      "grant_type=refresh_token",
    );
  });

  it("erro do marketplace vira exceção com status e corpo", async () => {
    const { provider } = providerWith(() => json({ error: "invalid_grant" }, 400));

    await expect(provider.exchangeCode({ code: "x", redirectUri: "y" })).rejects.toThrow(
      MercadoLivreApiError,
    );
  });
});

describe("MercadoLivreProvider · webhook", () => {
  it("aceita notificação da própria aplicação e extrai o id do evento", () => {
    const { provider } = providerWith(() => json({}));

    const result = provider.verifyWebhook(
      webhook({
        _id: "evento-1",
        resource: "/orders/2000003508897105",
        user_id: 123456789,
        topic: "orders_v2",
        application_id: 1234,
      }),
    );

    expect(result).toMatchObject({ valid: true, externalEventId: "evento-1" });
  });

  it("recusa notificação destinada a outra aplicação", () => {
    const { provider } = providerWith(() => json({}));

    const result = provider.verifyWebhook(
      webhook({ resource: "/orders/1", user_id: 1, topic: "orders_v2", application_id: 9999 }),
    );

    expect(result).toMatchObject({ valid: false });
  });

  it("recusa payload fora do formato", () => {
    const { provider } = providerWith(() => json({}));

    expect(provider.verifyWebhook(webhook({ qualquer: "coisa" }))).toMatchObject({ valid: false });
    expect(
      provider.verifyWebhook({ headers: {}, rawBody: Buffer.from("não é json"), path: "/x" }),
    ).toMatchObject({ valid: false });
  });

  it("extrai a referência do pedido — a notificação não traz a venda", () => {
    const { provider } = providerWith(() => json({}));

    const events = provider.parseWebhook(
      webhook({ resource: "/orders/2000003508897105", user_id: 123456789, topic: "orders_v2" }),
    );

    expect(events).toEqual([
      {
        topic: "orders_v2",
        externalAccountId: "123456789",
        resource: { kind: "order", externalId: "2000003508897105" },
      },
    ]);
  });

  it("marca tópicos que não são de pedido como desconhecidos", () => {
    const { provider } = providerWith(() => json({}));

    const events = provider.parseWebhook(
      webhook({ resource: "/items/MLB123", user_id: 1, topic: "items" }),
    );

    expect(events[0]?.resource.kind).toBe("unknown");
  });
});

describe("MercadoLivreProvider · pedidos", () => {
  it("mapeia o pedido para o domínio, em centavos", async () => {
    const { provider, fetchImpl } = providerWith(() => json(ML_ORDER));

    const order = await provider.fetchOrder(
      { kind: "order", externalId: "2000003508897105" },
      CONTEXT,
    );

    expect(order.externalId).toBe("2000003508897105");
    expect(order.status).toBe("PAID");
    expect(order.grossAmount.cents).toBe(18_840);
    expect(order.feeAmount.cents).toBe(1_250);
    expect(order.shippingAmount.cents).toBe(1_990);
    expect(order.netAmount.cents).toBe(17_590);
    expect(order.unitCount).toBe(2);
    expect(order.items[0]?.sku).toBe("TRV-AZ-12");
    // Sem a categoria, o ranking por categoria e o painel da TV que o exibe
    // ficam vazios para sempre — e vazios em silêncio, porque a rotação só
    // inclui painéis com conteúdo.
    expect(order.items[0]?.category).toBe("MLB1234");
    expect(order.customerExternalId).toBe("987654321");

    const [url, init] = fetchImpl.mock.calls[0] ?? [];
    expect(url).toBe("https://api.mercadolibre.com/orders/2000003508897105");
    expect((init?.headers as Record<string, string>)["authorization"]).toBe("Bearer APP_USR-token");
  });

  it("pagamento em processamento não fatura", async () => {
    const { provider } = providerWith(() => json({ ...ML_ORDER, status: "payment_in_process" }));
    const order = await provider.fetchOrder({ kind: "order", externalId: "1" }, CONTEXT);

    // O dinheiro ainda não entrou: tratar como pago inflaria o dia.
    expect(order.status).toBe("PENDING");
    expect(order.countsAsRevenue).toBe(false);
  });

  it("cancelado não entra no faturamento", async () => {
    const { provider } = providerWith(() => json({ ...ML_ORDER, status: "cancelled" }));
    const order = await provider.fetchOrder({ kind: "order", externalId: "1" }, CONTEXT);

    expect(order.status).toBe("CANCELLED");
    expect(order.countsAsRevenue).toBe(false);
  });

  it("status desconhecido cai em pendente em vez de quebrar", async () => {
    const { provider } = providerWith(() => json({ ...ML_ORDER, status: "algo_novo_do_ml" }));

    expect((await provider.fetchOrder({ kind: "order", externalId: "1" }, CONTEXT)).status).toBe(
      "PENDING",
    );
  });

  it("pedido sem comissão informada não vira NaN", async () => {
    const items = [{ ...ML_ORDER.order_items[0], sale_fee: null }];
    const { provider } = providerWith(() => json({ ...ML_ORDER, order_items: items }));

    const order = await provider.fetchOrder({ kind: "order", externalId: "1" }, CONTEXT);

    expect(order.feeAmount.cents).toBe(0);
    expect(order.netAmount.cents).toBe(18_840);
  });

  it("varre pedidos e devolve cursor enquanto houver páginas", async () => {
    const { provider, fetchImpl } = providerWith(() =>
      json({ results: [ML_ORDER], paging: { total: 120, offset: 0, limit: 50 } }),
    );

    const page = await provider.listOrdersSince(new Date("2026-07-01T00:00:00Z"), CONTEXT);

    expect(page.orders).toHaveLength(1);
    expect(page.nextCursor).toBe("1");

    const url = String(fetchImpl.mock.calls[0]?.[0]);
    expect(url).toContain("seller=123456789");
    expect(url).toContain("order.date_last_updated.from=2026-07-01");
  });

  it("última página não devolve cursor", async () => {
    const { provider } = providerWith(() =>
      json({ results: [ML_ORDER], paging: { total: 1, offset: 0, limit: 50 } }),
    );

    expect((await provider.listOrdersSince(new Date(), CONTEXT)).nextCursor).toBeUndefined();
  });

  it("continua da posição do cursor", async () => {
    const { provider, fetchImpl } = providerWith(() =>
      json({ results: [], paging: { total: 120, offset: 50, limit: 50 } }),
    );

    await provider.listOrdersSince(new Date(), { ...CONTEXT, cursor: "50" });

    expect(String(fetchImpl.mock.calls[0]?.[0])).toContain("offset=50");
  });
});

describe("MercadoLivreProvider · catálogo", () => {
  it("busca os anúncios em lotes e mapeia estoque", async () => {
    const { provider, fetchImpl } = providerWith((url) => {
      if (url.includes("/items/search")) return json({ results: ["MLB1", "MLB2"] });
      return json([
        {
          code: 200,
          body: {
            id: "MLB1",
            title: "Trava Azul",
            price: 18,
            available_quantity: 20,
            seller_custom_field: "TRV-AZ",
          },
        },
        {
          code: 200,
          body: { id: "MLB2", title: "Sem estoque", price: 8.9, available_quantity: 0 },
        },
      ]);
    });

    const products = await provider.listProducts(CONTEXT);

    expect(products).toHaveLength(2);
    expect(products[0]?.price.cents).toBe(1_800);
    expect(products[0]?.sku).toBe("TRV-AZ");
    expect(products[1]?.isOutOfStock).toBe(true);
    expect(String(fetchImpl.mock.calls[1]?.[0])).toContain("ids=MLB1,MLB2");
  });

  it("ignora anúncios que a API não conseguiu devolver", async () => {
    const { provider } = providerWith((url) => {
      if (url.includes("/items/search")) return json({ results: ["MLB1", "MLB2"] });
      return json([
        { code: 200, body: { id: "MLB1", title: "Ok", price: 10, available_quantity: 1 } },
        { code: 404, body: { id: "MLB2" } },
      ]);
    });

    expect(await provider.listProducts(CONTEXT)).toHaveLength(1);
  });

  it("vendedor sem anúncios não faz chamada extra", async () => {
    const { provider, fetchImpl } = providerWith(() => json({ results: [] }));

    expect(await provider.listProducts(CONTEXT)).toEqual([]);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});
