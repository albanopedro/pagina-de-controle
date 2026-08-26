import { loadRootEnv } from "@sld/contracts/node";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPrismaClient, type Database } from "../prisma-client";
import { runInTenantContext, runWithoutTenant } from "./tenant-context";

loadRootEnv();

const connectionString = process.env["TEST_DATABASE_URL"];
if (!connectionString) throw new Error("TEST_DATABASE_URL não definida");

const db: Database = createPrismaClient({ connectionString });

const ALFA = "rls-alfa";
const BETA = "rls-beta";

/**
 * Row Level Security como segunda camada.
 *
 * A extensão do Prisma já filtra toda operação de modelo. O que estes testes
 * provam é o que ela **não** cobre: SQL cru, que é justamente o caminho usado
 * quando o ORM não expressa a consulta desejada.
 */
describe("isolamento por RLS", () => {
  const countRaw = async () => {
    const rows = await db.$queryRaw<{ count: bigint }[]>`SELECT count(*) FROM orders`;
    return Number(rows[0]?.count ?? 0);
  };

  beforeAll(async () => {
    await runWithoutTenant(async () => {
      await db.$executeRaw`DELETE FROM order_items WHERE "companyId" IN (${ALFA}, ${BETA})`;
      await db.$executeRaw`DELETE FROM orders WHERE "companyId" IN (${ALFA}, ${BETA})`;
      await db.$executeRaw`DELETE FROM marketplace_connections WHERE "companyId" IN (${ALFA}, ${BETA})`;
      await db.$executeRaw`DELETE FROM companies WHERE id IN (${ALFA}, ${BETA})`;

      await db.marketplace.upsert({
        where: { id: "FAKE" },
        create: { id: "FAKE", name: "Simulador", capabilities: {} },
        update: {},
      });

      for (const id of [ALFA, BETA]) {
        await db.company.create({ data: { id, name: id, slug: id } });
        await db.marketplaceConnection.create({
          data: {
            id: `conn-${id}`,
            companyId: id,
            marketplaceId: "FAKE",
            externalAccountId: id,
            accessTokenCiphertext: "x",
            accessTokenIv: "x",
            accessTokenAuthTag: "x",
          },
        });
        await db.order.create({
          data: {
            companyId: id,
            connectionId: `conn-${id}`,
            marketplaceId: "FAKE",
            externalId: `ORD-${id}`,
            status: "PAID",
            grossAmount: "100.00",
            netAmount: "100.00",
            placedAt: new Date(),
          },
        });
      }
    });
  });

  afterAll(async () => {
    await runWithoutTenant(async () => {
      await db.$executeRaw`DELETE FROM orders WHERE "companyId" IN (${ALFA}, ${BETA})`;
      await db.$executeRaw`DELETE FROM marketplace_connections WHERE "companyId" IN (${ALFA}, ${BETA})`;
      await db.$executeRaw`DELETE FROM companies WHERE id IN (${ALFA}, ${BETA})`;
    });
    await db.$disconnect();
  });

  it("SQL cru dentro de um contexto de empresa não alcança a outra", async () => {
    // É o buraco que a extensão do Prisma não cobre: antes do RLS, esta
    // consulta enxergava os pedidos das duas empresas.
    const visto = await runInTenantContext({ companyId: ALFA }, async () => {
      await db.order.count();
      return countRaw();
    });

    expect(visto).toBe(1);
  });

  it("cada empresa enxerga apenas o próprio pedido", async () => {
    const alfa = await runInTenantContext(
      { companyId: ALFA },
      async () => db.$queryRaw<{ externalId: string }[]>`SELECT "externalId" FROM orders`,
    );

    const beta = await runInTenantContext(
      { companyId: BETA },
      async () => db.$queryRaw<{ externalId: string }[]>`SELECT "externalId" FROM orders`,
    );

    expect(alfa.map((row) => row.externalId)).toEqual([`ORD-${ALFA}`]);
    expect(beta.map((row) => row.externalId)).toEqual([`ORD-${BETA}`]);
  });

  it("sem contexto nenhum, a consulta crua não enxerga nada", async () => {
    // Fail-closed: esquecer de abrir contexto produz resultado vazio e visível,
    // em vez de vazamento silencioso.
    expect(await countRaw()).toBe(0);
  });

  it("operação global enxerga todas as empresas", async () => {
    const total = await runWithoutTenant(countRaw);

    // O webhook chega sem saber de quem é, e a autenticação precisa alcançar
    // qualquer empresa. Por isso o escopo global existe — mas é explícito.
    expect(total).toBeGreaterThanOrEqual(2);
  });

  it("o contexto não vaza entre chamadas na mesma conexão", async () => {
    await runInTenantContext({ companyId: ALFA }, countRaw);
    const depois = await runInTenantContext({ companyId: BETA }, countRaw);

    // `set_config(..., true)` é local à transação. Fosse `SET` de sessão, a
    // segunda chamada herdaria o recorte da primeira ao reusar a conexão.
    expect(depois).toBe(1);
  });

  it("escrever para outra empresa é recusado pelo banco", async () => {
    await expect(
      runInTenantContext(
        { companyId: ALFA },
        async () =>
          db.$executeRaw`
          INSERT INTO orders (id, "companyId", "connectionId", "marketplaceId", "externalId",
                              status, "grossAmount", "feeAmount", "shippingAmount", "netAmount",
                              currency, "placedAt", "createdAt", "updatedAt")
          VALUES ('invasor', ${BETA}, ${`conn-${BETA}`}, 'FAKE', 'INVASOR', 'PAID',
                  1, 0, 0, 1, 'BRL', now(), now(), now())`,
      ),
    ).rejects.toThrow();
  });
});
