import { loadRootEnv } from "@sld/contracts/node";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPrismaClient, type Database } from "../prisma-client";
import { runInTenantContext, runWithoutTenant } from "./tenant-context";
import { MissingTenantContextError } from "./tenant-extension";

loadRootEnv();

/**
 * O teste que não pode falhar: uma empresa jamais enxerga dado de outra.
 *
 * Exercita a extensão contra um Postgres real, não contra um mock — o objetivo é
 * provar que o SQL emitido carrega o filtro, não que a função foi chamada.
 */
describe("isolamento entre empresas", () => {
  let db: Database;
  let alfa: string;
  let beta: string;
  let connectionAlfa: string;
  let connectionBeta: string;

  type OrderCreateData = Parameters<Database["order"]["create"]>[0]["data"];

  /**
   * `companyId` é omitido de propósito: provar que a extensão o preenche é
   * metade do objetivo desta suíte. O cast existe porque os tipos gerados pelo
   * Prisma não enxergam a extensão — ver a nota em `prisma-client.ts`.
   */
  const orderFixture = (externalId: string, connectionId: string, companyId?: string) =>
    ({
      connectionId,
      marketplaceId: "FAKE",
      externalId,
      grossAmount: "100.00",
      netAmount: "90.00",
      placedAt: new Date(),
      ...(companyId ? { companyId } : {}),
    }) as unknown as OrderCreateData;

  beforeAll(async () => {
    const connectionString = process.env["TEST_DATABASE_URL"];
    if (!connectionString) throw new Error("TEST_DATABASE_URL não definida");

    db = createPrismaClient({ connectionString });

    await runWithoutTenant(async () => {
      await db.order.deleteMany({});
      await db.marketplaceConnection.deleteMany({});
      await db.company.deleteMany({ where: { slug: { in: ["alfa", "beta"] } } });

      await db.marketplace.upsert({
        where: { id: "FAKE" },
        create: { id: "FAKE", name: "Simulador", capabilities: {} },
        update: {},
      });

      const companyAlfa = await db.company.create({ data: { name: "Alfa", slug: "alfa" } });
      const companyBeta = await db.company.create({ data: { name: "Beta", slug: "beta" } });
      alfa = companyAlfa.id;
      beta = companyBeta.id;

      const makeConnection = (companyId: string) =>
        db.marketplaceConnection.create({
          data: {
            companyId,
            marketplaceId: "FAKE",
            externalAccountId: `acct-${companyId}`,
            accessTokenCiphertext: "x",
            accessTokenIv: "x",
            accessTokenAuthTag: "x",
          },
        });

      connectionAlfa = (await makeConnection(alfa)).id;
      connectionBeta = (await makeConnection(beta)).id;
    });

    await runInTenantContext({ companyId: alfa }, async () => {
      await db.order.create({ data: orderFixture("alfa-1", connectionAlfa) });
      await db.order.create({ data: orderFixture("alfa-2", connectionAlfa) });
    });

    await runInTenantContext({ companyId: beta }, async () => {
      await db.order.create({ data: orderFixture("beta-1", connectionBeta) });
    });
  });

  afterAll(async () => {
    await runWithoutTenant(async () => {
      await db.order.deleteMany({});
      await db.marketplaceConnection.deleteMany({});
      await db.company.deleteMany({ where: { slug: { in: ["alfa", "beta"] } } });
    });
    await db.$disconnect();
  });

  it("create atribui a empresa do contexto sem que a query informe", async () => {
    const orders = await runInTenantContext(
      { companyId: alfa },
      async () => await db.order.findMany(),
    );

    expect(orders).toHaveLength(2);
    expect(orders.every((order) => order.companyId === alfa)).toBe(true);
  });

  it("findMany só devolve a própria empresa", async () => {
    const fromBeta = await runInTenantContext(
      { companyId: beta },
      async () => await db.order.findMany(),
    );

    expect(fromBeta).toHaveLength(1);
    expect(fromBeta[0]?.externalId).toBe("beta-1");
  });

  it("count respeita o recorte", async () => {
    const [countAlfa, countBeta] = await Promise.all([
      runInTenantContext({ companyId: alfa }, async () => await db.order.count()),
      runInTenantContext({ companyId: beta }, async () => await db.order.count()),
    ]);

    expect(countAlfa).toBe(2);
    expect(countBeta).toBe(1);
  });

  it("findUnique de pedido alheio devolve null mesmo com o id correto", async () => {
    const target = await runInTenantContext(
      { companyId: beta },
      async () => await db.order.findFirstOrThrow({ where: { externalId: "beta-1" } }),
    );

    const leaked = await runInTenantContext(
      { companyId: alfa },
      async () => await db.order.findUnique({ where: { id: target.id } }),
    );

    expect(leaked).toBeNull();
  });

  it("updateMany não alcança linhas de outra empresa", async () => {
    const result = await runInTenantContext(
      { companyId: alfa },
      async () => await db.order.updateMany({ data: { status: "CANCELLED" } }),
    );

    expect(result.count).toBe(2);

    const betaOrder = await runInTenantContext(
      { companyId: beta },
      async () => await db.order.findFirstOrThrow({ where: { externalId: "beta-1" } }),
    );
    expect(betaOrder.status).toBe("PENDING");
  });

  it("deleteMany não alcança linhas de outra empresa", async () => {
    const result = await runInTenantContext(
      { companyId: beta },
      async () => await db.order.deleteMany({ where: { externalId: "alfa-1" } }),
    );

    expect(result.count).toBe(0);

    const stillThere = await runInTenantContext(
      { companyId: alfa },
      async () => await db.order.count({ where: { externalId: "alfa-1" } }),
    );
    expect(stillThere).toBe(1);
  });

  it("companyId informado na query não sobrepõe o do contexto", async () => {
    const created = await runInTenantContext(
      { companyId: alfa },
      async () =>
        // Tentativa explícita de gravar na empresa errada.
        await db.order.create({ data: orderFixture("alfa-3", connectionAlfa, beta) }),
    );

    expect(created.companyId).toBe(alfa);
  });

  it("consulta sem contexto de empresa falha em vez de retornar tudo", async () => {
    await expect(db.order.findMany()).rejects.toThrow(MissingTenantContextError);
  });

  it("modelos globais seguem acessíveis fora de contexto", async () => {
    await expect(db.marketplace.findMany()).resolves.toBeInstanceOf(Array);
  });
});
