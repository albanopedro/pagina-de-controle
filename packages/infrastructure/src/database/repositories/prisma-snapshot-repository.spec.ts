import { loadRootEnv } from "@sld/contracts/node";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createPrismaClient, type Database } from "../prisma-client";
import { runWithoutTenant } from "../tenant/tenant-context";
import { PrismaSnapshotRepository } from "./prisma-snapshot-repository";

loadRootEnv();

const connectionString = process.env["TEST_DATABASE_URL"];
if (!connectionString) throw new Error("TEST_DATABASE_URL não definida");

const db: Database = createPrismaClient({ connectionString });
const repository = new PrismaSnapshotRepository(db);

const SP = "America/Sao_Paulo";
let companyId: string;
let connectionId: string;

/**
 * Contra Postgres real: o que precisa ser provado aqui é a agregação SQL e o
 * recorte de dia por fuso — nenhum dos dois sobrevive a um dublê em memória.
 */
describe("PrismaSnapshotRepository", () => {
  beforeEach(async () => {
    await runWithoutTenant(async () => {
      await db.orderItem.deleteMany({});
      await db.order.deleteMany({});
      await db.metricSnapshot.deleteMany({});
      await db.marketplaceConnection.deleteMany({});
      await db.company.deleteMany({ where: { slug: "snapshot" } });

      await db.marketplace.upsert({
        where: { id: "FAKE" },
        create: { id: "FAKE", name: "Simulador", capabilities: {} },
        update: {},
      });

      const company = await db.company.create({
        data: { name: "Snapshot", slug: "snapshot", timezone: SP },
      });
      companyId = company.id;

      const connection = await db.marketplaceConnection.create({
        data: {
          companyId,
          marketplaceId: "FAKE",
          externalAccountId: "seller",
          accessTokenCiphertext: "x",
          accessTokenIv: "x",
          accessTokenAuthTag: "x",
        },
      });
      connectionId = connection.id;
    });
  });

  afterAll(async () => {
    await runWithoutTenant(async () => {
      await db.orderItem.deleteMany({});
      await db.order.deleteMany({});
      await db.metricSnapshot.deleteMany({});
      await db.marketplaceConnection.deleteMany({});
      await db.company.deleteMany({ where: { slug: "snapshot" } });
    });
    await db.$disconnect();
  });

  let sequence = 0;

  const addOrder = async (input: {
    placedAt: string;
    grossCents: number;
    status?: "PAID" | "CANCELLED" | "PENDING" | "REFUNDED" | "SHIPPED" | "DELIVERED";
    category?: string;
    quantity?: number;
    customerId?: string | null;
  }) => {
    sequence += 1;
    const gross = (input.grossCents / 100).toFixed(2);

    await runWithoutTenant(async () =>
      db.order.create({
        data: {
          companyId,
          connectionId,
          marketplaceId: "FAKE",
          externalId: `ORD-${sequence}`,
          status: input.status ?? "PAID",
          grossAmount: gross,
          netAmount: gross,
          placedAt: new Date(input.placedAt),
          items: {
            create: [
              {
                companyId,
                title: "Trava Azul",
                category: input.category ?? "Conexões",
                quantity: input.quantity ?? 1,
                unitPrice: gross,
                totalPrice: gross,
              },
            ],
          },
        },
      }),
    );
  };

  it("dia sem venda gera snapshot zerado, não ausência de snapshot", async () => {
    const metrics = await repository.rebuild(companyId, "2026-07-27", SP);

    expect(metrics).toMatchObject({ revenueCents: 0, orders: 0, avgTicketCents: 0 });
    expect(await repository.find(companyId, "2026-07-27")).toBeDefined();
  });

  it("agrega faturamento, pedidos e unidades do dia", async () => {
    await addOrder({ placedAt: "2026-07-27T15:00:00Z", grossCents: 10_000, quantity: 2 });
    await addOrder({ placedAt: "2026-07-27T18:00:00Z", grossCents: 20_000, quantity: 1 });

    const metrics = await repository.rebuild(companyId, "2026-07-27", SP);

    expect(metrics).toMatchObject({ revenueCents: 30_000, orders: 2, units: 3 });
    expect(metrics.avgTicketCents).toBe(15_000);
  });

  it("exclui cancelados do faturamento", async () => {
    await addOrder({ placedAt: "2026-07-27T15:00:00Z", grossCents: 10_000 });
    await addOrder({ placedAt: "2026-07-27T16:00:00Z", grossCents: 99_900, status: "CANCELLED" });

    expect((await repository.rebuild(companyId, "2026-07-27", SP)).revenueCents).toBe(10_000);
  });

  /**
   * O snapshot precisa aplicar **a mesma** regra da entidade `Order`, senão o
   * histórico diverge do que o Redis contou ao vivo — e a reconciliação horária
   * passa a acusar divergência para sempre.
   *
   * `PENDING` é o caso que escapava: é o estado inicial normal do Mercado Livre
   * (`confirmed`, `payment_in_process`), então a divergência não era rara.
   */
  it("aplica a mesma regra de faturamento da entidade Order", async () => {
    await addOrder({ placedAt: "2026-07-27T13:00:00Z", grossCents: 10_000, status: "PAID" });
    await addOrder({ placedAt: "2026-07-27T14:00:00Z", grossCents: 20_000, status: "SHIPPED" });
    await addOrder({ placedAt: "2026-07-27T15:00:00Z", grossCents: 30_000, status: "DELIVERED" });
    await addOrder({ placedAt: "2026-07-27T16:00:00Z", grossCents: 99_900, status: "PENDING" });
    await addOrder({ placedAt: "2026-07-27T17:00:00Z", grossCents: 88_800, status: "CANCELLED" });
    await addOrder({ placedAt: "2026-07-27T18:00:00Z", grossCents: 77_700, status: "REFUNDED" });

    const metrics = await repository.rebuild(companyId, "2026-07-27", SP);

    expect(metrics).toMatchObject({ revenueCents: 60_000, orders: 3 });
  });

  it("recorta o dia pelo fuso da empresa, não pelo do servidor", async () => {
    // 28/07 às 02:00 UTC ainda é 27/07 às 23:00 em São Paulo.
    await addOrder({ placedAt: "2026-07-28T02:00:00Z", grossCents: 5_000 });
    // 27/07 às 02:00 UTC ainda é 26/07 em São Paulo.
    await addOrder({ placedAt: "2026-07-27T02:00:00Z", grossCents: 7_000 });

    expect((await repository.rebuild(companyId, "2026-07-27", SP)).revenueCents).toBe(5_000);
    expect((await repository.rebuild(companyId, "2026-07-26", SP)).revenueCents).toBe(7_000);
  });

  it("distribui o faturamento na hora local", async () => {
    await addOrder({ placedAt: "2026-07-27T15:00:00Z", grossCents: 10_000 });

    const metrics = await repository.rebuild(companyId, "2026-07-27", SP);

    // 15h UTC é 12h em São Paulo.
    expect(metrics.hourlyRevenueCents[12]).toBe(10_000);
    expect(metrics.hourlyRevenueCents[15]).toBe(0);
  });

  it("ranqueia categorias por unidades", async () => {
    await addOrder({
      placedAt: "2026-07-27T15:00:00Z",
      grossCents: 1_000,
      category: "Conexões",
      quantity: 2,
    });
    await addOrder({
      placedAt: "2026-07-27T16:00:00Z",
      grossCents: 1_000,
      category: "Mangueiras",
      quantity: 9,
    });

    const metrics = await repository.rebuild(companyId, "2026-07-27", SP);

    expect(metrics.topCategories.map((c) => c.name)).toEqual(["Mangueiras", "Conexões"]);
    expect(metrics.topCategories[0]?.units).toBe(9);
  });

  it("calcula o tempo médio entre vendas", async () => {
    await addOrder({ placedAt: "2026-07-27T15:00:00Z", grossCents: 1_000 });
    await addOrder({ placedAt: "2026-07-27T16:00:00Z", grossCents: 1_000 });
    await addOrder({ placedAt: "2026-07-27T17:00:00Z", grossCents: 1_000 });

    // Duas horas decorridas, dois intervalos: média de uma hora.
    expect((await repository.rebuild(companyId, "2026-07-27", SP)).avgTimeBetweenSalesMs).toBe(
      3_600_000,
    );
  });

  it("reconstruir duas vezes não duplica o snapshot", async () => {
    await addOrder({ placedAt: "2026-07-27T15:00:00Z", grossCents: 10_000 });

    await repository.rebuild(companyId, "2026-07-27", SP);
    await repository.rebuild(companyId, "2026-07-27", SP);

    const rows = await runWithoutTenant(async () =>
      db.metricSnapshot.findMany({ where: { companyId } }),
    );
    expect(rows).toHaveLength(1);
  });

  it("reconstruir reflete correções feitas depois", async () => {
    await addOrder({ placedAt: "2026-07-27T15:00:00Z", grossCents: 10_000 });
    await repository.rebuild(companyId, "2026-07-27", SP);

    // É o caso que torna o snapshot a *correção* do cache: a venda foi
    // cancelada depois de o dia já ter sido fechado.
    await runWithoutTenant(async () =>
      db.order.updateMany({ where: { companyId }, data: { status: "CANCELLED" } }),
    );

    expect((await repository.rebuild(companyId, "2026-07-27", SP)).revenueCents).toBe(0);
  });

  it("resume vários dias de uma vez, omitindo os que não existem", async () => {
    await addOrder({ placedAt: "2026-07-27T15:00:00Z", grossCents: 10_000 });
    await repository.rebuild(companyId, "2026-07-27", SP);

    const summary = await repository.summarize(companyId, ["2026-07-27", "2026-07-20"]);

    expect(summary.get("2026-07-27")?.revenueCents).toBe(10_000);
    expect(summary.has("2026-07-20")).toBe(false);
  });

  it("soma o mês inteiro para a meta mensal", async () => {
    await addOrder({ placedAt: "2026-07-10T15:00:00Z", grossCents: 10_000 });
    await addOrder({ placedAt: "2026-07-20T15:00:00Z", grossCents: 25_000 });
    await addOrder({ placedAt: "2026-08-01T15:00:00Z", grossCents: 99_900 });

    await repository.rebuild(companyId, "2026-07-10", SP);
    await repository.rebuild(companyId, "2026-07-20", SP);
    await repository.rebuild(companyId, "2026-08-01", SP);

    // Agosto não entra no total de julho.
    expect(await repository.monthTotal(companyId, "2026-07")).toBe(35_000);
  });

  /**
   * O dia corrente também tem snapshot — a reconciliação horária o grava para o
   * dia não ficar sem histórico se o processo cair antes das 3h. Quem soma este
   * total ao faturamento ao vivo precisa poder tirá-lo, senão conta em dobro.
   */
  it("exclui um dia do total do mês quando pedido", async () => {
    await addOrder({ placedAt: "2026-07-10T15:00:00Z", grossCents: 10_000 });
    await addOrder({ placedAt: "2026-07-27T15:00:00Z", grossCents: 25_000 });

    await repository.rebuild(companyId, "2026-07-10", SP);
    await repository.rebuild(companyId, "2026-07-27", SP);

    expect(await repository.monthTotal(companyId, "2026-07")).toBe(35_000);
    expect(await repository.monthTotal(companyId, "2026-07", "2026-07-27")).toBe(10_000);
  });

  it("lista apenas empresas com conexão — as demais não têm o que agregar", async () => {
    const companies = await repository.companiesToSnapshot();

    expect(companies.some((company) => company.companyId === companyId)).toBe(true);
    expect(companies.every((company) => company.timeZone.length > 0)).toBe(true);
  });
});
