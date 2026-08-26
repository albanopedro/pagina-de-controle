import { IngestMarketplaceOrder } from "@sld/application";
import { createRedis } from "../../cache/redis-client";
import { RedisMetricsStore } from "../../cache/redis-metrics-store";
import { RedisEventPublisher } from "../../messaging/redis-event-publisher";
import { loadRootEnv } from "@sld/contracts/node";
import { Money, Order, OrderItem } from "@sld/domain";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { FakeProvider } from "../../marketplaces/fake/fake-provider";
import { CredentialAwareProviderFactory } from "../../marketplaces/provider-factory";
import { testRedisUrl } from "../../../test/redis-url";
import { createPrismaClient, type Database } from "../prisma-client";
import { runInTenantContext, runWithoutTenant } from "../tenant/tenant-context";
import { TokenVault } from "../../crypto/token-vault";
import { PrismaTenantScope } from "../tenant/prisma-tenant-scope";
import { PrismaConnectionRepository } from "./prisma-connection-repository";
import { PrismaOrderRepository } from "./prisma-order-repository";

loadRootEnv();

/**
 * A tese da Fase 3.5: uma venda do simulador chega ao Postgres pelo mesmo
 * caminho que os providers reais vão usar — provider → caso de uso → repositório.
 *
 * Contra banco de verdade, porque o que precisa ser provado aqui é o SQL: a
 * idempotência mora numa restrição única, não em código de aplicação.
 */
describe("ingestão de pedidos", () => {
  let db: Database;
  let redis: ReturnType<typeof createRedis>;
  const vault = new TokenVault({
    keys: { 1: Buffer.alloc(32, 7).toString("hex") },
    currentVersion: 1,
  });
  let useCase: IngestMarketplaceOrder;
  let companyId: string;
  let connectionId: string;

  beforeAll(async () => {
    const connectionString = process.env["TEST_DATABASE_URL"];
    if (!connectionString) throw new Error("TEST_DATABASE_URL não definida");

    // Redis próprio: esta suíte também dá `flushdb()`, que ignora `keyPrefix`
    // e apagaria as métricas do dia de quem estiver com o painel aberto.
    const redisUrl = testRedisUrl();

    db = createPrismaClient({ connectionString });

    await runWithoutTenant(async () => {
      await db.orderItem.deleteMany({});
      await db.order.deleteMany({});
      await db.customer.deleteMany({});
      await db.marketplaceConnection.deleteMany({});
      await db.company.deleteMany({ where: { slug: "ingestao" } });

      await db.marketplace.upsert({
        where: { id: "FAKE" },
        create: { id: "FAKE", name: "Simulador", capabilities: {} },
        update: {},
      });

      const company = await db.company.create({ data: { name: "Ingestão", slug: "ingestao" } });
      companyId = company.id;

      const sealed = vault.seal("token-de-teste");
      const connection = await db.marketplaceConnection.create({
        data: {
          companyId,
          marketplaceId: "FAKE",
          externalAccountId: "fake-seller",
          accessTokenCiphertext: sealed.ciphertext,
          accessTokenIv: sealed.iv,
          accessTokenAuthTag: sealed.authTag,
          keyVersion: sealed.keyVersion,
        },
      });
      connectionId = connection.id;
    });

    redis = createRedis({ url: redisUrl, keyPrefix: "test:" });

    useCase = new IngestMarketplaceOrder({
      connections: new PrismaConnectionRepository(db, vault),
      providers: new CredentialAwareProviderFactory({
        // O simulador dispensa credencial — é o que permite este teste rodar
        // sem nenhuma configuração de marketplace.
        credentials: { find: async () => Promise.resolve(undefined) },
        fallback: {},
        callbackUrl: () => "http://localhost:3000/api/oauth/fake/callback",
      }),
      orders: new PrismaOrderRepository(db),
      tenants: new PrismaTenantScope(),
      metrics: new RedisMetricsStore(redis),
      events: new RedisEventPublisher(redis),
    });
  });

  beforeEach(async () => {
    await runWithoutTenant(async () => {
      await db.orderItem.deleteMany({});
      await db.order.deleteMany({});
    });
    await redis.flushdb();
  });

  afterAll(async () => {
    await runWithoutTenant(async () => {
      await db.orderItem.deleteMany({});
      await db.order.deleteMany({});
      await db.customer.deleteMany({});
      await db.marketplaceConnection.deleteMany({});
      await db.company.deleteMany({ where: { slug: "ingestao" } });
    });
    await redis.flushdb();
    redis.disconnect();
    await db.$disconnect();
  });

  const sample = (externalId: string, status: "PAID" | "CANCELLED" = "PAID") =>
    Order.create({
      marketplaceId: "FAKE",
      externalId,
      status,
      grossAmount: Money.fromCents(12_345),
      feeAmount: Money.fromCents(1_500),
      placedAt: new Date("2026-07-27T15:00:00Z"),
      customerExternalId: "CLI-1",
      items: [
        OrderItem.create({ title: "Trava Azul", quantity: 3, unitPrice: Money.fromCents(4_115) }),
      ],
    });

  it("grava o pedido com valores exatos em centavos", async () => {
    const result = await useCase.execute({
      kind: "order",
      connectionId,
      order: sample("ORD-100"),
    });

    expect(result.created).toBe(true);

    const persisted = await runWithoutTenant(async () =>
      db.order.findUniqueOrThrow({
        where: { connectionId_externalId: { connectionId, externalId: "ORD-100" } },
        include: { items: true },
      }),
    );

    expect(persisted.companyId).toBe(companyId);
    expect(persisted.grossAmount.toString()).toBe("123.45");
    expect(persisted.feeAmount.toString()).toBe("15");
    expect(persisted.netAmount.toString()).toBe("108.45");
    expect(persisted.items).toHaveLength(1);
    expect(persisted.items[0]?.totalPrice.toString()).toBe("123.45");
  });

  it("reprocessar o mesmo pedido atualiza em vez de duplicar", async () => {
    await useCase.execute({ kind: "order", connectionId, order: sample("ORD-200") });
    const second = await useCase.execute({
      kind: "order",
      connectionId,
      order: sample("ORD-200", "CANCELLED"),
    });

    expect(second.created).toBe(false);
    expect(second.previousStatus).toBe("PAID");

    const rows = await runWithoutTenant(async () =>
      db.order.findMany({ where: { externalId: "ORD-200" }, include: { items: true } }),
    );

    // A restrição única é quem garante isto — não o código de aplicação.
    expect(rows).toHaveLength(1);
    expect(rows[0]?.status).toBe("CANCELLED");
    expect(rows[0]?.items).toHaveLength(1);
  });

  it("o pedido nasce dentro da empresa da conexão", async () => {
    await useCase.execute({ kind: "order", connectionId, order: sample("ORD-300") });

    const visible = await runInTenantContext({ companyId }, async () => db.order.count());
    const invisible = await runInTenantContext({ companyId: "outra-empresa" }, async () =>
      db.order.count(),
    );

    expect(visible).toBe(1);
    expect(invisible).toBe(0);
  });

  it("cria o comprador sob demanda e reaproveita nas vendas seguintes", async () => {
    await useCase.execute({ kind: "order", connectionId, order: sample("ORD-400") });
    await useCase.execute({ kind: "order", connectionId, order: sample("ORD-401") });

    const customers = await runWithoutTenant(async () =>
      db.customer.findMany({ where: { externalId: "CLI-1" } }),
    );

    expect(customers).toHaveLength(1);
  });

  it("uma varredura do simulador entra inteira pelo pipeline", async () => {
    const provider = new FakeProvider({ seed: 77 });
    const { orders } = await provider.listOrdersSince(new Date(Date.now() - 6 * 60 * 60 * 1000), {
      connectionId,
      externalAccountId: "fake-seller",
      accessToken: "",
    });

    for (const order of orders) {
      await useCase.execute({ kind: "order", connectionId, order });
    }

    const persisted = await runInTenantContext({ companyId }, async () =>
      db.order.findMany({ include: { items: true } }),
    );

    expect(persisted).toHaveLength(orders.length);
    for (const row of persisted) {
      expect(row.items.length).toBeGreaterThan(0);
      expect(Number(row.netAmount)).toBeLessThan(Number(row.grossAmount));
    }
  });

  it("o webhook do simulador leva ao mesmo pedido, buscando pela referência", async () => {
    const result = await useCase.execute({
      kind: "reference",
      connectionId,
      ref: { kind: "order", externalId: "ORD-WEBHOOK" },
    });

    expect(result.created).toBe(true);

    const persisted = await runWithoutTenant(async () =>
      db.order.findUniqueOrThrow({
        where: { connectionId_externalId: { connectionId, externalId: "ORD-WEBHOOK" } },
        include: { items: true },
      }),
    );

    expect(persisted.items.length).toBeGreaterThan(0);
  });
});
