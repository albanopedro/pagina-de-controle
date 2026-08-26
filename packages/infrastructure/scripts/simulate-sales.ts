import { IngestMarketplaceOrder } from "@sld/application";
import { loadRootEnv } from "@sld/contracts/node";
import { createPrismaClient } from "../src/database/prisma-client";
import { PrismaConnectionRepository } from "../src/database/repositories/prisma-connection-repository";
import { PrismaOrderRepository } from "../src/database/repositories/prisma-order-repository";
import { PrismaTenantScope } from "../src/database/tenant/prisma-tenant-scope";
import { runWithoutTenant } from "../src/database/tenant/tenant-context";
import { FakeProvider } from "../src/marketplaces/fake/fake-provider";
import { CredentialAwareProviderFactory } from "../src/marketplaces/provider-factory";
import { createRedis } from "../src/cache/redis-client";
import { RedisMetricsStore } from "../src/cache/redis-metrics-store";
import { RedisEventPublisher } from "../src/messaging/redis-event-publisher";
import { TokenVault } from "../src/crypto/token-vault";

/**
 * Injeta vendas simuladas pelo pipeline real.
 *
 *     pnpm simulate --count 20 --interval 2000
 *
 * Serve para ver a dashboard com dado plausível antes de existir integração de
 * marketplace, e vira o gerador de eventos do tempo real na Fase 3.6.
 */
loadRootEnv();

function argument(name: string, fallback: number): number {
  const index = process.argv.indexOf(`--${name}`);
  if (index === -1) return fallback;

  const value = Number(process.argv[index + 1]);
  return Number.isFinite(value) ? value : fallback;
}

const money = (cents: number) =>
  (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

async function main(): Promise<void> {
  const connectionString = process.env["DATABASE_URL"];
  if (!connectionString) throw new Error("DATABASE_URL não definida");

  const redisUrl = process.env["REDIS_URL"];
  if (!redisUrl) throw new Error("REDIS_URL não definida");

  const encryptionKey = process.env["ENCRYPTION_KEY"];
  if (!encryptionKey) throw new Error("ENCRYPTION_KEY não definida");

  const vault = new TokenVault({ keys: { 1: encryptionKey }, currentVersion: 1 });

  const count = argument("count", 10);
  const intervalMs = argument("interval", 0);

  const db = createPrismaClient({ connectionString });
  const provider = new FakeProvider({ seed: Date.now() % 100_000 });

  const redis = createRedis({ url: redisUrl });

  const useCase = new IngestMarketplaceOrder({
    connections: new PrismaConnectionRepository(db, vault),
    providers: new CredentialAwareProviderFactory({
      // O simulador dispensa credencial; é o que permite rodar sem configuração.
      credentials: { find: async () => Promise.resolve(undefined) },
      fallback: {},
      callbackUrl: () => "http://localhost:3000/api/oauth/fake/callback",
    }),
    orders: new PrismaOrderRepository(db),
    tenants: new PrismaTenantScope(),
    metrics: new RedisMetricsStore(redis),
    // Publica de verdade: com a API de pé, a TV acende enquanto o script roda.
    events: new RedisEventPublisher(redis),
  });

  const connection = await runWithoutTenant(async () =>
    db.marketplaceConnection.findFirst({
      where: { marketplaceId: "FAKE" },
      select: { id: true, company: { select: { name: true } } },
    }),
  );

  if (!connection) {
    console.error("Nenhuma conexão do simulador encontrada. Rode `pnpm db:seed` antes.");
    process.exit(1);
  }

  console.warn(`Gerando ${count} venda(s) para "${connection.company.name}"…\n`);

  let revenue = 0;

  for (let index = 0; index < count; index += 1) {
    const order = provider.generateOrder();
    const result = await useCase.execute({ kind: "order", connectionId: connection.id, order });
    revenue += order.revenue.cents;

    console.warn(
      [
        `  ${String(index + 1).padStart(3)}`,
        money(order.grossAmount.cents).padStart(12),
        order.status.padEnd(9),
        `${order.items.length} item(ns)`,
        result.created ? "novo" : "atualizado",
      ].join(" · "),
    );

    if (intervalMs > 0 && index < count - 1) {
      await new Promise((resolve) => setTimeout(resolve, intervalMs));
    }
  }

  redis.disconnect();
  await db.$disconnect();
  console.warn(`\nFaturamento gerado: ${money(revenue)} (cancelados não contam).`);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
