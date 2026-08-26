import { createHmac } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { ShopeeApiError, ShopeeProvider } from "./shopee.provider";

const PARTNER_ID = "1000123";
const PARTNER_KEY = "chave-secreta-da-aplicacao";
const REDIRECT = "http://localhost:3000/api/oauth/shopee/callback";
const NOW = 1_785_000_000_000;

const CONTEXT = {
  connectionId: "conn-1",
  externalAccountId: "77001",
  accessToken: "token-de-acesso",
  timeZone: "America/Sao_Paulo",
};

function build(responses: unknown[]) {
  const calls: string[] = [];
  const queue = [...responses];

  const fetchImpl = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    void init;
    calls.push(String(input));
    return {
      ok: true,
      status: 200,
      json: async () => Promise.resolve(queue.shift() ?? {}),
      text: async () => Promise.resolve(""),
    } as unknown as Response;
  });

  const provider = new ShopeeProvider({
    partnerId: PARTNER_ID,
    partnerKey: PARTNER_KEY,
    redirectUri: REDIRECT,
    fetchImpl: fetchImpl as unknown as typeof fetch,
    now: () => NOW,
  });

  return { provider, calls, fetchImpl };
}

const sign = (base: string) => createHmac("sha256", PARTNER_KEY).update(base).digest("hex");

describe("ShopeeProvider", () => {
  describe("assinatura", () => {
    it("assina a autorização com partner id, caminho e timestamp", () => {
      const { provider } = build([]);
      const url = new URL(provider.buildAuthorizationUrl({ state: "abc", redirectUri: REDIRECT }));

      const timestamp = String(Math.floor(NOW / 1000));
      const expected = sign(`${PARTNER_ID}/api/v2/shop/auth_partner${timestamp}`);

      expect(url.searchParams.get("sign")).toBe(expected);
      expect(url.searchParams.get("partner_id")).toBe(PARTNER_ID);
    });

    it("nunca coloca a partner key na URL", () => {
      const { provider } = build([]);
      const url = provider.buildAuthorizationUrl({ state: "abc", redirectUri: REDIRECT });

      expect(url).not.toContain(PARTNER_KEY);
    });

    it("leva o nosso state dentro do redirect, já que a Shopee não o devolve", () => {
      const { provider } = build([]);
      const url = new URL(
        provider.buildAuthorizationUrl({ state: "nonce-123", redirectUri: REDIRECT }),
      );

      const redirect = new URL(url.searchParams.get("redirect") ?? "");
      expect(redirect.searchParams.get("state")).toBe("nonce-123");
    });

    it("a assinatura autenticada inclui token e loja", async () => {
      const { provider, calls } = build([{ response: { order_list: [], more: false } }]);

      await provider.listOrdersSince(new Date(NOW - 60_000), CONTEXT);

      const timestamp = String(Math.floor(NOW / 1000));
      const path = "/api/v2/order/get_order_list";
      const expected = sign(
        `${PARTNER_ID}${path}${timestamp}${CONTEXT.accessToken}${CONTEXT.externalAccountId}`,
      );

      expect(new URL(calls[0] ?? "").searchParams.get("sign")).toBe(expected);
    });
  });

  describe("tokens", () => {
    it("troca o código informando a loja", async () => {
      const { provider, fetchImpl } = build([
        {
          access_token: "acc",
          refresh_token: "ref",
          expire_in: 14_400,
          shop_id_list: [77001],
        },
      ]);

      const tokens = await provider.exchangeCode({
        code: "codigo",
        redirectUri: REDIRECT,
        externalAccountId: "77001",
      });

      expect(tokens).toMatchObject({
        accessToken: "acc",
        refreshToken: "ref",
        externalAccountId: "77001",
      });
      expect(tokens.expiresAt?.getTime()).toBe(NOW + 14_400_000);

      const body = JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body));
      expect(body).toMatchObject({ code: "codigo", shop_id: 77001 });
    });

    it("recusa a troca sem shop_id em vez de chamar a API", async () => {
      const { provider, fetchImpl } = build([]);

      await expect(
        provider.exchangeCode({ code: "codigo", redirectUri: REDIRECT }),
      ).rejects.toThrow(ShopeeApiError);
      expect(fetchImpl).not.toHaveBeenCalled();
    });

    it("renova usando a loja da conexão", async () => {
      const { provider, fetchImpl } = build([{ access_token: "novo", refresh_token: "novo-ref" }]);

      await provider.refreshTokens({ refreshToken: "antigo", externalAccountId: "77001" });

      const body = JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body));
      expect(body).toMatchObject({ refresh_token: "antigo", shop_id: 77001 });
    });

    it("erro de negócio vem com status 200 e precisa virar exceção", async () => {
      const { provider } = build([{ error: "invalid_code", message: "code expirado" }]);

      // A Shopee responde 200 mesmo em erro: sem esta checagem, o fluxo seguiria
      // com token indefinido.
      await expect(
        provider.exchangeCode({ code: "x", redirectUri: REDIRECT, externalAccountId: "1" }),
      ).rejects.toThrow(/invalid_code/);
    });
  });

  describe("webhook", () => {
    const body = JSON.stringify({ code: 3, shop_id: 77001, data: { ordersn: "2607ABC" } });

    const rawWith = (authorization?: string) => ({
      headers: authorization ? { authorization } : {},
      rawBody: Buffer.from(body),
      path: "/webhooks/shopee",
    });

    const validSignature = () =>
      sign(`${REDIRECT.replace(/\/callback$/, "")}/webhooks/shopee|${body}`);

    it("recusa push sem assinatura", () => {
      const { provider } = build([]);
      expect(provider.verifyWebhook(rawWith())).toMatchObject({ valid: false });
    });

    it("recusa assinatura errada", () => {
      const { provider } = build([]);
      expect(provider.verifyWebhook(rawWith("a".repeat(64)))).toMatchObject({ valid: false });
    });

    it("aceita assinatura válida", () => {
      const { provider } = build([]);
      expect(provider.verifyWebhook(rawWith(validSignature()))).toMatchObject({ valid: true });
    });

    /**
     * Reserializar o corpo invalida a assinatura — e é exatamente o que a API
     * fazia enquanto `rawBody` não era populado pelo Nest.
     *
     * O corpo aqui é semanticamente idêntico ao assinado: mesmas chaves, mesmos
     * valores, só com espaçamento e ordem diferentes, que é o que um
     * `JSON.parse` + `JSON.stringify` produz. Os demais testes desta suíte
     * assinam a mesma string que verificam, então nenhum deles pegava o defeito.
     */
    it("recusa corpo reserializado, ainda que o conteúdo seja o mesmo", () => {
      const { provider } = build([]);

      const reserializado = JSON.stringify(JSON.parse(body), ["shop_id", "code", "data"], 2);
      expect(reserializado).not.toBe(body);

      const recusado = provider.verifyWebhook({
        headers: { authorization: validSignature() },
        rawBody: Buffer.from(reserializado),
        path: "/webhooks/shopee",
      });

      expect(recusado).toMatchObject({ valid: false });
    });

    it("extrai a referência do pedido do push de status", () => {
      const { provider } = build([]);

      expect(provider.parseWebhook(rawWith(validSignature()))).toEqual([
        {
          topic: "order_status",
          externalAccountId: "77001",
          resource: { kind: "order", externalId: "2607ABC" },
        },
      ]);
    });

    it("ignora push que não é de pedido", () => {
      const { provider } = build([]);
      const outro = {
        headers: {},
        rawBody: Buffer.from(JSON.stringify({ code: 1, data: {} })),
        path: "/webhooks/shopee",
      };

      expect(provider.parseWebhook(outro)).toEqual([]);
    });
  });

  describe("pedidos", () => {
    const order = {
      order_sn: "2607ABC",
      order_status: "READY_TO_SHIP",
      currency: "BRL",
      total_amount: 138.9,
      create_time: Math.floor(NOW / 1000),
      buyer_user_id: 4242,
      item_list: [
        {
          item_id: 555,
          item_name: "Trava Azul",
          item_sku: "TRV-AZ",
          model_quantity_purchased: 2,
          model_discounted_price: 69.45,
          model_original_price: 79.9,
        },
      ],
    };

    it("converte valores da unidade da moeda para centavos", async () => {
      const { provider } = build([{ response: { order_list: [order] } }]);

      const result = await provider.fetchOrder({ kind: "order", externalId: "2607ABC" }, CONTEXT);

      // 138,90 em reais → 13890 centavos. Sem isso o faturamento sairia 100x menor.
      expect(result.grossAmount.cents).toBe(13_890);
      expect(result.items[0]?.unitPrice.cents).toBe(6_945);
      expect(result.items[0]?.quantity).toBe(2);
    });

    it("interpreta o horário em segundos, não milissegundos", async () => {
      const { provider } = build([{ response: { order_list: [order] } }]);

      const result = await provider.fetchOrder({ kind: "order", externalId: "2607ABC" }, CONTEXT);

      expect(result.placedAt.getTime()).toBe(Math.floor(NOW / 1000) * 1000);
    });

    it("cancelamento em análise ainda fatura", async () => {
      const { provider } = build([
        { response: { order_list: [{ ...order, order_status: "IN_CANCEL" }] } },
      ]);

      const result = await provider.fetchOrder({ kind: "order", externalId: "2607ABC" }, CONTEXT);

      // `IN_CANCEL` é pedido de cancelamento em análise: tirar o faturamento
      // agora seria remover uma venda que pode continuar valendo.
      expect(result.status).toBe("PAID");
      expect(result.countsAsRevenue).toBe(true);
    });

    it("cancelamento efetivo não fatura", async () => {
      const { provider } = build([
        { response: { order_list: [{ ...order, order_status: "CANCELLED" }] } },
      ]);

      const result = await provider.fetchOrder({ kind: "order", externalId: "2607ABC" }, CONTEXT);
      expect(result.countsAsRevenue).toBe(false);
    });

    it("pedido sem itens continua sendo faturamento", async () => {
      const { provider } = build([{ response: { order_list: [{ ...order, item_list: [] }] } }]);

      const result = await provider.fetchOrder({ kind: "order", externalId: "2607ABC" }, CONTEXT);

      expect(result.items).toHaveLength(1);
      expect(result.grossAmount.cents).toBe(13_890);
    });

    it("quebra a varredura em janelas de 15 dias", async () => {
      const vazio = { response: { order_list: [], more: false } };
      const { provider, calls } = build([vazio, vazio, vazio, vazio]);

      // A API recusa intervalo maior que 15 dias, então um backfill de 30
      // precisa de duas passagens.
      await provider.listOrdersSince(new Date(NOW - 30 * 24 * 60 * 60 * 1000), CONTEXT);
      expect(calls.length).toBe(2);

      calls.length = 0;
      await provider.listOrdersSince(new Date(NOW - 40 * 24 * 60 * 60 * 1000), CONTEXT);
      expect(calls.length).toBe(3);
    });

    it("segue o cursor até acabar", async () => {
      const { provider, calls } = build([
        { response: { order_list: [{ order_sn: "A" }], more: true, next_cursor: "c1" } },
        { response: { order_list: [{ order_sn: "B" }], more: false } },
        { response: { order_list: [order, { ...order, order_sn: "B" }] } },
      ]);

      const { orders } = await provider.listOrdersSince(new Date(NOW - 60_000), CONTEXT);

      expect(new URL(calls[1] ?? "").searchParams.get("cursor")).toBe("c1");
      expect(orders).toHaveLength(2);
    });

    it("busca detalhes em lote, não um por pedido", async () => {
      const codes = Array.from({ length: 60 }, (_, index) => ({ order_sn: `SN-${index}` }));

      const { provider, calls } = build([
        { response: { order_list: codes, more: false } },
        { response: { order_list: [] } },
        { response: { order_list: [] } },
      ]);

      await provider.listOrdersSince(new Date(NOW - 60_000), CONTEXT);

      // 60 pedidos em lotes de 50: uma listagem e dois detalhamentos.
      expect(calls.length).toBe(3);
      expect(new URL(calls[1] ?? "").searchParams.get("order_sn_list")?.split(",")).toHaveLength(
        50,
      );
    });
  });

  describe("catálogo", () => {
    it("lista anúncios com preço e estoque", async () => {
      const { provider } = build([
        { response: { item: [{ item_id: 555 }], has_next_page: false } },
        {
          response: {
            item_list: [
              {
                item_id: 555,
                item_name: "Trava Azul",
                item_sku: "TRV-AZ",
                category_id: 100629,
                price_info: [{ current_price: 24.5 }],
                stock_info_v2: { summary_info: { total_available_stock: 0 } },
              },
            ],
          },
        },
      ]);

      const [product] = await provider.listProducts(CONTEXT);

      expect(product?.price.cents).toBe(2_450);
      expect(product?.isOutOfStock).toBe(true);
      expect(product?.category).toBe("100629");
    });
  });
});
