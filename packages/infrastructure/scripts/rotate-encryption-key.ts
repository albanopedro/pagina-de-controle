import { loadRootEnv } from "@sld/contracts/node";
import { TokenVault } from "../src/crypto/token-vault";
import { createPrismaClient } from "../src/database/prisma-client";
import { runWithoutTenant } from "../src/database/tenant/tenant-context";

/**
 * Reencripta com a chave atual tudo que ainda está gravado com uma chave antiga.
 *
 *     pnpm rotate-keys
 *
 * Uso: gere uma chave nova (`openssl rand -hex 32`), suba `ENCRYPTION_KEY_VERSION`
 * e `ENCRYPTION_KEY` para o novo par, mova o par antigo para
 * `ENCRYPTION_KEYS_PREVIOUS` (formato "versão:chave,versão:chave"), reinicie a
 * API e rode este script. Sem a chave antiga registrada, as linhas que ainda não
 * foram migradas ficam ilegíveis — abrir com ela é justamente o que este script faz
 * antes de regravar com a nova.
 */
loadRootEnv();

function parsePreviousKeys(raw: string | undefined): Record<number, string> {
  if (!raw) return {};

  return raw
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean)
    .reduce<Record<number, string>>((acc, entry) => {
      const [version, key] = entry.split(":");
      if (version && key) acc[Number(version)] = key;
      return acc;
    }, {});
}

async function main(): Promise<void> {
  const connectionString = process.env["DATABASE_URL"];
  if (!connectionString) throw new Error("DATABASE_URL não definida");

  const currentVersion = Number(process.env["ENCRYPTION_KEY_VERSION"] ?? 1);
  const currentKey = process.env["ENCRYPTION_KEY"];
  if (!currentKey) throw new Error("ENCRYPTION_KEY não definida");

  const vault = new TokenVault({
    keys: {
      ...parsePreviousKeys(process.env["ENCRYPTION_KEYS_PREVIOUS"]),
      [currentVersion]: currentKey,
    },
    currentVersion,
  });

  const db = createPrismaClient({ connectionString });

  console.warn(`Reencriptando para a versão ${currentVersion}…\n`);

  const connections = await runWithoutTenant(async () =>
    db.marketplaceConnection.findMany({
      where: { keyVersion: { not: currentVersion } },
      select: {
        id: true,
        keyVersion: true,
        accessTokenCiphertext: true,
        accessTokenIv: true,
        accessTokenAuthTag: true,
        refreshTokenCiphertext: true,
        refreshTokenIv: true,
        refreshTokenAuthTag: true,
      },
    }),
  );

  let rotated = 0;

  for (const row of connections) {
    const access = vault.seal(
      vault.open({
        ciphertext: row.accessTokenCiphertext,
        iv: row.accessTokenIv,
        authTag: row.accessTokenAuthTag,
        keyVersion: row.keyVersion,
      }),
    );

    const refresh =
      row.refreshTokenCiphertext && row.refreshTokenIv && row.refreshTokenAuthTag
        ? vault.seal(
            vault.open({
              ciphertext: row.refreshTokenCiphertext,
              iv: row.refreshTokenIv,
              authTag: row.refreshTokenAuthTag,
              keyVersion: row.keyVersion,
            }),
          )
        : undefined;

    await runWithoutTenant(async () =>
      db.marketplaceConnection.update({
        where: { id: row.id },
        data: {
          accessTokenCiphertext: access.ciphertext,
          accessTokenIv: access.iv,
          accessTokenAuthTag: access.authTag,
          ...(refresh
            ? {
                refreshTokenCiphertext: refresh.ciphertext,
                refreshTokenIv: refresh.iv,
                refreshTokenAuthTag: refresh.authTag,
              }
            : {}),
          keyVersion: currentVersion,
        },
      }),
    );

    rotated += 1;
    console.warn(`  conexão ${row.id} · versão ${row.keyVersion} → ${currentVersion}`);
  }

  const credentials = await runWithoutTenant(async () =>
    db.marketplaceCredential.findMany({
      where: { keyVersion: { not: currentVersion } },
      select: {
        id: true,
        keyVersion: true,
        clientSecretCiphertext: true,
        clientSecretIv: true,
        clientSecretAuthTag: true,
      },
    }),
  );

  for (const row of credentials) {
    const sealed = vault.seal(
      vault.open({
        ciphertext: row.clientSecretCiphertext,
        iv: row.clientSecretIv,
        authTag: row.clientSecretAuthTag,
        keyVersion: row.keyVersion,
      }),
    );

    await runWithoutTenant(async () =>
      db.marketplaceCredential.update({
        where: { id: row.id },
        data: {
          clientSecretCiphertext: sealed.ciphertext,
          clientSecretIv: sealed.iv,
          clientSecretAuthTag: sealed.authTag,
          keyVersion: currentVersion,
        },
      }),
    );

    rotated += 1;
    console.warn(`  credencial ${row.id} · versão ${row.keyVersion} → ${currentVersion}`);
  }

  await db.$disconnect();

  if (rotated === 0) {
    console.warn("Nada para reencriptar — tudo já está na versão atual.");
    return;
  }

  console.warn(
    `\n${rotated} registro(s) reencriptado(s). Agora é seguro remover a chave antiga de ` +
      "ENCRYPTION_KEYS_PREVIOUS.",
  );
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
