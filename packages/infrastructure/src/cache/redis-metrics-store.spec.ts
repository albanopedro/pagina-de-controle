import type { OrderSummary } from "@sld/contracts/realtime";
import type { MetricsDelta } from "@sld/domain";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { testRedisUrl } from "../../test/redis-url";
import { createRedis, type Redis } from "./redis-client";
import { RedisMetricsStore } from "./redis-metrics-store";

// Esta suíte é a que causava o estrago: `flushdb()` sobre o Redis da aplicação
// zerava as métricas do dia. Ver `test/redis-url.ts`.
const redis: Redis = createRedis({ url: testRedisUrl(), keyPrefix: "spec-metrics:" });
const store = new RedisMetricsStore(redis);
const KEY = { companyId: "company-1", date: "2026-07-27" };

let placedAtSeconds = 0;

/** Cada venda ganha um horário distinto: o índice ordena por horário da venda. */
const order = (id: string, title: string): OrderSummary => {
  placedAtSeconds += 1;
  return {
    id,
    externalId: `EXT-${id}`,
    marketplaceId: "FAKE",
    status: "PAID",
    grossAmountCents: 10_000,
    placedAt: new Date(Date.UTC(2026, 6, 27, 15, 0, placedAtSeconds)).toISOString(),
    itemCount: 1,
    title,
  };
};

const delta = (overrides: Partial<MetricsDelta> = {}): MetricsDelta => ({
  revenueCents: 10_000,
  orders: 1,
  units: 2,
  hour: 12,
  marketplaceId: "FAKE",
  buyerExternalId: "CLI-1",
  products: [{ key: "P-1", title: "Trava Azul", units: 2, revenueCents: 10_000 }],
  categories: [{ name: "Conexões", units: 2, revenueCents: 10_000 }],
  ...overrides,
});

describe("RedisMetricsStore", () => {
  beforeEach(async () => {
    await redis.flushdb();
  });

  afterAll(async () => {
    await redis.flushdb();
    redis.disconnect();
  });

  it("dia sem venda devolve tudo zerado, não erro", async () => {
    const metrics = await store.read(KEY);

    expect(metrics).toMatchObject({ revenueCents: 0, orders: 0, avgTicketCents: 0 });
    expect(metrics.hourlyRevenueCents).toHaveLength(24);
    expect(metrics.topProducts).toEqual([]);
  });

  it("acumula vendas e calcula o ticket médio", async () => {
    await store.apply(KEY, delta());
    const metrics = await store.apply(KEY, delta({ revenueCents: 20_000, units: 1 }));

    expect(metrics).toMatchObject({ revenueCents: 30_000, orders: 2, units: 3 });
    expect(metrics.avgTicketCents).toBe(15_000);
  });

  it("distribui o faturamento na hora local certa", async () => {
    await store.apply(KEY, delta({ hour: 9 }));
    const metrics = await store.apply(KEY, delta({ hour: 22, revenueCents: 5_000 }));

    expect(metrics.hourlyRevenueCents[9]).toBe(10_000);
    expect(metrics.hourlyRevenueCents[22]).toBe(5_000);
    expect(metrics.hourlyRevenueCents[0]).toBe(0);
  });

  it("conta compradores distintos, não pedidos", async () => {
    await store.apply(KEY, delta({ buyerExternalId: "CLI-1" }));
    await store.apply(KEY, delta({ buyerExternalId: "CLI-1" }));
    const metrics = await store.apply(KEY, delta({ buyerExternalId: "CLI-2" }));

    expect(metrics.orders).toBe(3);
    expect(metrics.uniqueBuyers).toBe(2);
  });

  it("separa faturamento por canal", async () => {
    await store.apply(KEY, delta({ marketplaceId: "MERCADO_LIVRE", revenueCents: 18_840 }));
    const metrics = await store.apply(
      KEY,
      delta({ marketplaceId: "SHOPEE", revenueCents: 13_869 }),
    );

    expect(metrics.revenueByMarketplaceCents).toEqual({
      MERCADO_LIVRE: 18_840,
      SHOPEE: 13_869,
    });
  });

  it("ordena o ranking por unidades vendidas", async () => {
    const produto = (key: string, title: string, units: number) =>
      delta({ products: [{ key, title, units, revenueCents: 1_000 }] });

    await store.apply(KEY, produto("P-1", "Trava Azul", 2));
    await store.apply(KEY, produto("P-2", "Mangueira", 7));
    const metrics = await store.apply(KEY, produto("P-3", "Abraçadeira", 5));

    expect(metrics.topProducts.map((product) => product.title)).toEqual([
      "Mangueira",
      "Abraçadeira",
      "Trava Azul",
    ]);
    expect(metrics.topProducts[0]?.units).toBe(7);
  });

  /**
   * O ranking ao vivo precisa devolver o mesmo campo que o snapshot devolve.
   * Enquanto saía zerado daqui e com valor real de lá, o mesmo campo do mesmo
   * contrato valia coisas diferentes conforme a origem.
   */
  it("acumula o faturamento do ranking, não só as unidades", async () => {
    await store.apply(
      KEY,
      delta({ products: [{ key: "P-1", title: "Trava Azul", units: 2, revenueCents: 3_000 }] }),
    );
    const metrics = await store.apply(
      KEY,
      delta({ products: [{ key: "P-1", title: "Trava Azul", units: 1, revenueCents: 1_500 }] }),
    );

    expect(metrics.topProducts[0]).toMatchObject({ units: 3, revenueCents: 4_500 });
  });

  it("acumula o faturamento por categoria", async () => {
    await store.apply(
      KEY,
      delta({ categories: [{ name: "Conexões", units: 2, revenueCents: 3_000 }] }),
    );
    const metrics = await store.apply(
      KEY,
      delta({ categories: [{ name: "Conexões", units: 1, revenueCents: 1_500 }] }),
    );

    expect(metrics.topCategories[0]).toMatchObject({ units: 3, revenueCents: 4_500 });
  });

  it("cancelamento reverte também o faturamento do ranking", async () => {
    await store.apply(
      KEY,
      delta({ products: [{ key: "P-1", title: "Trava Azul", units: 3, revenueCents: 4_500 }] }),
    );
    const metrics = await store.apply(
      KEY,
      delta({ products: [{ key: "P-1", title: "Trava Azul", units: -1, revenueCents: -1_500 }] }),
    );

    expect(metrics.topProducts[0]).toMatchObject({ units: 2, revenueCents: 3_000 });
  });

  it("delta negativo reverte o faturamento", async () => {
    await store.apply(KEY, delta());
    const metrics = await store.apply(
      KEY,
      delta({
        revenueCents: -10_000,
        orders: -1,
        units: -2,
        products: [{ key: "P-1", title: "Trava Azul", units: -2, revenueCents: -10_000 }],
      }),
    );

    expect(metrics).toMatchObject({ revenueCents: 0, orders: 0, units: 0 });
    // Produto que voltou a zero some do ranking em vez de aparecer com 0.
    expect(metrics.topProducts).toEqual([]);
  });

  it("comprador permanece contado mesmo após cancelamento", async () => {
    await store.apply(KEY, delta({ buyerExternalId: "CLI-7" }));
    const metrics = await store.apply(
      KEY,
      delta({ revenueCents: -10_000, orders: -1, units: -2, buyerExternalId: "CLI-7" }),
    );

    // A pessoa comprou naquele dia; o cancelamento não desfaz o fato.
    expect(metrics.uniqueBuyers).toBe(1);
    expect(metrics.revenueCents).toBe(0);
  });

  it("delta vazio não altera nada e ainda devolve o estado", async () => {
    await store.apply(KEY, delta());
    const metrics = await store.apply(
      KEY,
      delta({ revenueCents: 0, orders: 0, units: 0, products: [] }),
    );

    expect(metrics.revenueCents).toBe(10_000);
    expect(metrics.orders).toBe(1);
  });

  it("dias diferentes não se misturam", async () => {
    await store.apply(KEY, delta());
    await store.apply({ ...KEY, date: "2026-07-28" }, delta({ revenueCents: 500 }));

    expect((await store.read(KEY)).revenueCents).toBe(10_000);
    expect((await store.read({ ...KEY, date: "2026-07-28" })).revenueCents).toBe(500);
  });

  it("empresas diferentes não se misturam", async () => {
    await store.apply(KEY, delta());
    await store.apply({ ...KEY, companyId: "company-2" }, delta({ revenueCents: 777 }));

    expect((await store.read(KEY)).revenueCents).toBe(10_000);
    expect((await store.read({ ...KEY, companyId: "company-2" })).revenueCents).toBe(777);
  });

  it("ordena o ranking de categorias por unidades", async () => {
    const cat = (name: string, units: number) =>
      delta({ categories: [{ name, units, revenueCents: 1_000 }] });

    await store.apply(KEY, cat("Conexões", 3));
    await store.apply(KEY, cat("Mangueiras", 9));
    const metrics = await store.apply(KEY, cat("Fixação", 5));

    expect(metrics.topCategories.map((c) => c.name)).toEqual(["Mangueiras", "Fixação", "Conexões"]);
  });

  it("não há tempo médio entre vendas com menos de duas vendas", async () => {
    await store.apply(KEY, delta(), order("o-1", "Trava Azul"));

    expect((await store.read(KEY)).avgTimeBetweenSalesMs).toBeNull();
  });

  it("calcula o tempo médio entre vendas a partir da primeira e da última", async () => {
    // Três vendas separadas por 1s cada: dois intervalos, média de 1000ms.
    await store.apply(KEY, delta(), order("o-1", "A"));
    await store.apply(KEY, delta(), order("o-2", "B"));
    const metrics = await store.apply(KEY, delta(), order("o-3", "C"));

    expect(metrics.orders).toBe(3);
    expect(metrics.avgTimeBetweenSalesMs).toBe(1_000);
  });

  it("guarda as últimas vendas, da mais recente para a mais antiga", async () => {
    await store.apply(KEY, delta(), order("o-1", "Trava Azul"));
    const metrics = await store.apply(KEY, delta(), order("o-2", "Mangueira"));

    expect(metrics.recentOrders.map((o) => o.id)).toEqual(["o-2", "o-1"]);
    expect(metrics.recentOrders[0]?.title).toBe("Mangueira");
  });

  it("as últimas vendas sobrevivem à leitura — a TV reinicia com a lista cheia", async () => {
    await store.apply(KEY, delta(), order("o-1", "Trava Azul"));

    // É o caminho do handshake: nenhuma venda nova, só leitura do estado.
    expect((await store.read(KEY)).recentOrders).toHaveLength(1);
  });

  it("reprocessar uma venda atualiza a linha em vez de duplicá-la", async () => {
    const original = order("o-1", "Trava Azul");
    await store.apply(KEY, delta(), original);

    // Mesmo id, conteúdo diferente: é exatamente o caso que uma lista serializada
    // não deduplica.
    const metrics = await store.apply(
      KEY,
      delta({ revenueCents: 0, orders: 0, units: 0, products: [] }),
      { ...original, status: "CANCELLED" },
    );

    expect(metrics.recentOrders).toHaveLength(1);
    expect(metrics.recentOrders[0]?.status).toBe("CANCELLED");
  });

  it("mantém apenas as vendas mais recentes", async () => {
    for (let index = 0; index < 20; index += 1) {
      await store.apply(KEY, delta(), order(`o-${index}`, "Item"));
    }

    const metrics = await store.read(KEY);

    // Lista limitada: a TV mostra as últimas, e a memória não cresce sem fim.
    expect(metrics.recentOrders.length).toBeLessThanOrEqual(12);
    expect(metrics.recentOrders[0]?.id).toBe("o-19");
  });

  it("expira as chaves para não vazar memória", async () => {
    await store.apply(KEY, delta());

    const ttl = await redis.ttl(`m:${KEY.companyId}:${KEY.date}`);
    expect(ttl).toBeGreaterThan(0);
  });

  /**
   * O caminho que existe porque a TV já mostrou R$ 0,00 num dia de venda.
   *
   * Perder o Redis no meio do dia — reinício da máquina sem AOF, `flushdb`,
   * despejo por memória — zerava a tela até o fechamento das 3h, com os pedidos
   * intactos no Postgres. A reconciliação horária via a divergência e só
   * escrevia um aviso em log.
   */
  describe("restore", () => {
    it("reconstrói o dia inteiro a partir da verdade do banco", async () => {
      await store.apply(KEY, delta());
      const verdade = await store.read(KEY);

      // O cache some, como se o Redis tivesse reiniciado.
      await redis.flushdb();
      expect((await store.read(KEY)).revenueCents).toBe(0);

      await store.restore(KEY, verdade);
      const reparado = await store.read(KEY);

      expect(reparado.revenueCents).toBe(verdade.revenueCents);
      expect(reparado.orders).toBe(verdade.orders);
      expect(reparado.units).toBe(verdade.units);
      expect(reparado.avgTicketCents).toBe(verdade.avgTicketCents);
      expect(reparado.hourlyRevenueCents).toEqual(verdade.hourlyRevenueCents);
      expect(reparado.byMarketplace).toEqual(verdade.byMarketplace);
      expect(reparado.topProducts).toEqual(verdade.topProducts);
      // Compradores são um SET no Redis e uma contagem no contrato: não dá para
      // saber quem eram, então a contagem volta como base.
      expect(reparado.uniqueBuyers).toBe(verdade.uniqueBuyers);
    });

    it("substitui em vez de somar, para uma perda parcial não inflar o número", async () => {
      await store.apply(KEY, delta());
      const verdade = await store.read(KEY);

      // Sem apagar nada: se o restore somasse, o faturamento dobraria.
      await store.restore(KEY, verdade);

      expect((await store.read(KEY)).revenueCents).toBe(verdade.revenueCents);
    });

    it("a venda seguinte continua somando sobre o valor reconstruído", async () => {
      await store.apply(KEY, delta());
      const verdade = await store.read(KEY);

      await redis.flushdb();
      await store.restore(KEY, verdade);
      await store.apply(KEY, delta({ buyerExternalId: "CLI-2" }));

      const depois = await store.read(KEY);

      expect(depois.revenueCents).toBe(verdade.revenueCents * 2);
      expect(depois.orders).toBe(verdade.orders + 1);
      // Base reconstruída (1) mais o comprador novo (1).
      expect(depois.uniqueBuyers).toBe(2);
    });

    it("mantém a expiração, para o reparo não virar vazamento de memória", async () => {
      await store.apply(KEY, delta());
      const verdade = await store.read(KEY);

      await redis.flushdb();
      await store.restore(KEY, verdade);

      expect(await redis.ttl(`m:${KEY.companyId}:${KEY.date}`)).toBeGreaterThan(0);
    });
  });
});
