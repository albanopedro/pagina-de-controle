import type { CredentialRepository, MarketplaceCredentials } from "@sld/application";
import type { MarketplaceId } from "@sld/domain";
import type { TokenVault } from "../../crypto/token-vault";
import type { Database } from "../prisma-client";
import { runInTenantContext, runWithoutTenant } from "../tenant/tenant-context";

export type StoredCredential = {
  marketplaceId: MarketplaceId;
  clientId: string;
  updatedAt: Date;
};

/**
 * Credenciais da aplicação que a empresa registrou no marketplace.
 *
 * O `clientSecret` entra cifrado e só sai por aqui, no momento de construir o
 * provider. Nenhuma rota devolve o segredo — a tela mostra apenas o `clientId` e
 * a data da última atualização, o suficiente para o administrador saber que está
 * configurado e quando mudou.
 */
export class PrismaCredentialRepository implements CredentialRepository {
  constructor(
    private readonly db: Database,
    private readonly vault: TokenVault,
  ) {}

  /**
   * Lê fora do contexto de empresa porque quem resolve credencial nem sempre
   * está dentro de uma requisição — a renovação de tokens roda em segundo plano,
   * a partir do agendador.
   */
  async find(
    companyId: string,
    marketplaceId: MarketplaceId,
  ): Promise<MarketplaceCredentials | undefined> {
    return runWithoutTenant(async () => {
      const found = await this.db.marketplaceCredential.findUnique({
        where: { companyId_marketplaceId: { companyId, marketplaceId } },
        select: {
          clientId: true,
          clientSecretCiphertext: true,
          clientSecretIv: true,
          clientSecretAuthTag: true,
          keyVersion: true,
        },
      });

      if (!found) return undefined;

      return {
        clientId: found.clientId,
        clientSecret: this.vault.open({
          ciphertext: found.clientSecretCiphertext,
          iv: found.clientSecretIv,
          authTag: found.clientSecretAuthTag,
          keyVersion: found.keyVersion,
        }),
      };
    });
  }

  /**
   * O que a tela pode mostrar: nunca o segredo.
   *
   * Diferente dos demais métodos, este roda **dentro** do contexto da empresa:
   * é uma listagem pedida por uma requisição autenticada, então o recorte por
   * tenant é exatamente o comportamento desejado. Os outros leem fora dele
   * porque quem os chama nem sempre está numa requisição — a renovação de
   * tokens roda no agendador.
   */
  async list(companyId: string): Promise<StoredCredential[]> {
    return runInTenantContext({ companyId }, async () =>
      this.db.marketplaceCredential.findMany({
        select: { marketplaceId: true, clientId: true, updatedAt: true },
      }),
    );
  }

  async save(input: {
    companyId: string;
    marketplaceId: MarketplaceId;
    clientId: string;
    clientSecret: string;
  }): Promise<void> {
    const sealed = this.vault.seal(input.clientSecret);

    const data = {
      clientId: input.clientId,
      clientSecretCiphertext: sealed.ciphertext,
      clientSecretIv: sealed.iv,
      clientSecretAuthTag: sealed.authTag,
      keyVersion: sealed.keyVersion,
    };

    await runWithoutTenant(async () => {
      await this.db.marketplaceCredential.upsert({
        where: {
          companyId_marketplaceId: {
            companyId: input.companyId,
            marketplaceId: input.marketplaceId,
          },
        },
        create: { companyId: input.companyId, marketplaceId: input.marketplaceId, ...data },
        update: data,
      });
    });
  }

  async remove(companyId: string, marketplaceId: MarketplaceId): Promise<boolean> {
    return runWithoutTenant(async () => {
      const { count } = await this.db.marketplaceCredential.deleteMany({
        where: { companyId, marketplaceId },
      });

      return count > 0;
    });
  }
}
