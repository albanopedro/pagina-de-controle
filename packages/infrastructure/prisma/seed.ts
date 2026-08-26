import { loadRootEnv } from "@sld/contracts/node";
import { TokenVault } from "../src/crypto/token-vault";
import { createPrismaClient } from "../src/database/prisma-client";
import { runWithoutTenant } from "../src/database/tenant/tenant-context";

loadRootEnv();

const MARKETPLACES = [
  {
    id: "MERCADO_LIVRE" as const,
    name: "Mercado Livre",
    capabilities: { webhooks: true, polling: true, sqs: false, catalog: true, stock: true },
    docsUrl: "https://developers.mercadolivre.com.br",
  },
  {
    id: "SHOPEE" as const,
    name: "Shopee",
    capabilities: { webhooks: true, polling: true, sqs: false, catalog: true, stock: true },
    docsUrl: "https://open.shopee.com/documents",
  },
  {
    // SP-API não entrega webhook HTTP: notificações vêm por SQS/EventBridge.
    id: "AMAZON" as const,
    name: "Amazon",
    capabilities: { webhooks: false, polling: true, sqs: true, catalog: true, stock: true },
    docsUrl: "https://developer-docs.amazon.com/sp-api",
  },
  {
    id: "MAGALU" as const,
    name: "Magalu",
    capabilities: { webhooks: false, polling: true, sqs: false, catalog: true, stock: false },
    docsUrl: null,
  },
  {
    id: "FAKE" as const,
    name: "Simulador",
    capabilities: { webhooks: true, polling: true, sqs: false, catalog: true, stock: true },
    docsUrl: null,
  },
];

async function main(): Promise<void> {
  const connectionString = process.env["DATABASE_URL"];
  if (!connectionString) throw new Error("DATABASE_URL não definida");

  const db = createPrismaClient({ connectionString });

  // O catálogo de marketplaces e a criação de empresas são globais por natureza.
  await runWithoutTenant(async () => {
    for (const marketplace of MARKETPLACES) {
      await db.marketplace.upsert({
        where: { id: marketplace.id },
        create: marketplace,
        update: { name: marketplace.name, capabilities: marketplace.capabilities },
      });
    }

    // A empresa da instalação. Uma só: não há login nem seleção — mas
    // `companyId` continua particionando pedidos, métricas e salas de socket.
    const company = await db.company.upsert({
      where: { slug: "demo" },
      create: { name: "Minha Loja", slug: "demo" },
      update: {},
    });

    // Conexão com o simulador: é o que permite rodar o pipeline de vendas sem
    // credencial de marketplace nenhuma. O token é fictício, mas precisa estar
    // realmente cifrado — o repositório abre o cofre em toda leitura.
    await db.marketplaceConnection.upsert({
      where: {
        companyId_marketplaceId_externalAccountId: {
          companyId: company.id,
          marketplaceId: "FAKE",
          externalAccountId: "fake-seller",
        },
      },
      create: {
        companyId: company.id,
        marketplaceId: "FAKE",
        externalAccountId: "fake-seller",
        nickname: "Simulador",
        ...sealPlaceholder(),
      },
      // Também no update: reexecutar o seed repara uma conexão do simulador
      // gravada antes do cofre existir.
      update: sealPlaceholder(),
    });

    // Meta do dia: sem uma, a TV mostra ranking no lugar do progresso.
    const today = new Date();
    const period = new Date(
      Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()),
    );

    // `findFirst` + create/update em vez de upsert: a unicidade da meta por
    // empresa vive num índice parcial, que o Prisma não expõe como chave.
    const existingGoal = await db.goal.findFirst({
      where: { companyId: company.id, type: "DAILY", marketplaceId: null, period },
      select: { id: true },
    });

    if (existingGoal) {
      await db.goal.update({
        where: { id: existingGoal.id },
        data: { targetAmount: "1500.00", active: true },
      });
    } else {
      await db.goal.create({
        data: {
          companyId: company.id,
          type: "DAILY",
          scope: "COMPANY",
          targetAmount: "1500.00",
          period,
        },
      });
    }

    console.warn(
      `✓ ${MARKETPLACES.length} marketplaces, empresa da instalação, conexão do simulador, meta do dia`,
    );
  });

  await db.$disconnect();
}

/**
 * O simulador não autentica contra nada, mas a coluna guarda material cifrado
 * de verdade: gravar string vazia faria toda leitura da conexão falhar no cofre.
 */
function sealPlaceholder() {
  const vault = new TokenVault({
    keys: { [Number(process.env["ENCRYPTION_KEY_VERSION"] ?? 1)]: requireKey() },
    currentVersion: Number(process.env["ENCRYPTION_KEY_VERSION"] ?? 1),
  });

  const sealed = vault.seal("simulador-sem-credencial");

  return {
    accessTokenCiphertext: sealed.ciphertext,
    accessTokenIv: sealed.iv,
    accessTokenAuthTag: sealed.authTag,
    keyVersion: sealed.keyVersion,
  };
}

function requireKey(): string {
  const key = process.env["ENCRYPTION_KEY"];
  if (!key) throw new Error("ENCRYPTION_KEY não definida — veja o .env.example");
  return key;
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
