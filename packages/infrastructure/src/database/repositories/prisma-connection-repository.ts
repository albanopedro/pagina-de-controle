import type {
  ConnectionRepository,
  ConnectionWriter,
  ExpiringConnection,
  MarketplaceConnection,
  OAuthTokens,
} from "@sld/application";
import type { MarketplaceId } from "@sld/domain";
import type { SealedToken, TokenVault } from "../../crypto/token-vault";
import type { Database } from "../prisma-client";
import { runWithoutTenant } from "../tenant/tenant-context";

/** O mínimo para a varredura periódica decidir o que sincronizar. Sem tokens. */
export type SyncableConnection = {
  connectionId: string;
  companyId: string;
  marketplaceId: MarketplaceId;
  /** Marca d'água da última sincronização. `null` = nunca sincronizou. */
  lastSyncAt: Date | null;
};

const SELECTION = {
  id: true,
  companyId: true,
  marketplaceId: true,
  externalAccountId: true,
  syncCursor: true,
  accessTokenCiphertext: true,
  accessTokenIv: true,
  accessTokenAuthTag: true,
  refreshTokenCiphertext: true,
  refreshTokenIv: true,
  refreshTokenAuthTag: true,
  keyVersion: true,
  expiresAt: true,
  status: true,
  company: { select: { timezone: true } },
} as const;

type ConnectionRow = {
  id: string;
  companyId: string;
  marketplaceId: MarketplaceId;
  externalAccountId: string;
  syncCursor: string | null;
  accessTokenCiphertext: string;
  accessTokenIv: string;
  accessTokenAuthTag: string;
  keyVersion: number;
  company: { timezone: string };
};

/**
 * Conexões de marketplace.
 *
 * Lê fora do contexto de empresa de propósito: quem resolve a conexão é
 * justamente quem ainda **não sabe** de que empresa o evento é — um webhook
 * chega identificando só a conta do marketplace. A empresa sai daqui.
 *
 * Os tokens são abertos na leitura e selados na escrita. Em nenhum momento um
 * token trafega em claro fora deste método, e o texto claro jamais é gravado.
 *
 * Implementa **duas** portas de propósito, e agora declara as duas: leitura
 * (`ConnectionRepository`) e escrita (`ConnectionWriter`) são interfaces
 * separadas por intenção — quem ingere venda só precisa ler — mas o adapter é
 * um só. Declarar apenas uma delas escondia metade do contrato do compilador.
 */
export class PrismaConnectionRepository implements ConnectionRepository, ConnectionWriter {
  constructor(
    private readonly db: Database,
    private readonly vault: TokenVault,
  ) {}

  async findById(connectionId: string): Promise<MarketplaceConnection | undefined> {
    return runWithoutTenant(async () => {
      const found = await this.db.marketplaceConnection.findUnique({
        where: { id: connectionId },
        select: SELECTION,
      });

      return found ? this.toDomain(found) : undefined;
    });
  }

  async findByExternalAccount(
    marketplaceId: MarketplaceId,
    externalAccountId: string,
  ): Promise<MarketplaceConnection | undefined> {
    return runWithoutTenant(async () => {
      const found = await this.db.marketplaceConnection.findFirst({
        where: { marketplaceId, externalAccountId, status: "ACTIVE" },
        select: SELECTION,
      });

      return found ? this.toDomain(found) : undefined;
    });
  }

  /**
   * Conexões prestes a expirar.
   *
   * O recorte por janela evita renovar tudo a cada passagem do agendador: só
   * entra o que realmente está perto de vencer.
   */
  async findExpiring(within: Date): Promise<ExpiringConnection[]> {
    return runWithoutTenant(async () => {
      const rows = await this.db.marketplaceConnection.findMany({
        where: {
          status: "ACTIVE",
          expiresAt: { lte: within },
          refreshTokenCiphertext: { not: null },
        },
        select: SELECTION,
      });

      const refreshable: ExpiringConnection[] = [];

      for (const row of rows) {
        if (!row.refreshTokenCiphertext || !row.refreshTokenIv || !row.refreshTokenAuthTag) {
          continue;
        }

        refreshable.push({
          connectionId: row.id,
          companyId: row.companyId,
          marketplaceId: row.marketplaceId,
          externalAccountId: row.externalAccountId,
          refreshToken: this.vault.open({
            ciphertext: row.refreshTokenCiphertext,
            iv: row.refreshTokenIv,
            authTag: row.refreshTokenAuthTag,
            keyVersion: row.keyVersion,
          }),
        });
      }

      return refreshable;
    });
  }

  /**
   * Conexões vivas, para a varredura periódica de pedidos.
   *
   * Devolve só o que o agendador precisa para decidir — quem sincroniza depois
   * resolve a conexão inteira por `findById`, que é onde os tokens são
   * decifrados. Manter token fora desta lista evita descriptografar credencial
   * de conexão que a passagem vai ignorar.
   *
   * `lastSyncAt` vem junto porque é a marca d'água: a varredura pede ao
   * marketplace o que mudou desde então.
   */
  async listSyncable(): Promise<SyncableConnection[]> {
    return runWithoutTenant(async () => {
      const rows = await this.db.marketplaceConnection.findMany({
        where: { status: "ACTIVE" },
        select: { id: true, companyId: true, marketplaceId: true, lastSyncAt: true },
        orderBy: { createdAt: "asc" },
      });

      return rows.map((row) => ({
        connectionId: row.id,
        companyId: row.companyId,
        marketplaceId: row.marketplaceId,
        lastSyncAt: row.lastSyncAt,
      }));
    });
  }

  /** Grava tokens novos, selados. Usado no callback do OAuth e na renovação. */
  async saveTokens(connectionId: string, tokens: OAuthTokens): Promise<void> {
    const access = this.vault.seal(tokens.accessToken);
    const refresh = tokens.refreshToken ? this.vault.seal(tokens.refreshToken) : undefined;

    await runWithoutTenant(async () => {
      await this.db.marketplaceConnection.update({
        where: { id: connectionId },
        data: {
          ...accessColumns(access),
          ...(refresh ? refreshColumns(refresh) : {}),
          keyVersion: access.keyVersion,
          expiresAt: tokens.expiresAt ?? null,
          scopes: tokens.scopes,
          status: "ACTIVE",
          statusReason: null,
        },
      });
    });
  }

  /** Cria ou atualiza a conexão de uma conta de marketplace numa empresa. */
  async upsertConnection(input: {
    companyId: string;
    marketplaceId: MarketplaceId;
    tokens: OAuthTokens;
    nickname?: string;
  }): Promise<string> {
    const access = this.vault.seal(input.tokens.accessToken);
    const refresh = input.tokens.refreshToken
      ? this.vault.seal(input.tokens.refreshToken)
      : undefined;

    const shared = {
      ...accessColumns(access),
      ...(refresh ? refreshColumns(refresh) : {}),
      keyVersion: access.keyVersion,
      expiresAt: input.tokens.expiresAt ?? null,
      scopes: input.tokens.scopes,
      status: "ACTIVE" as const,
      statusReason: null,
      ...(input.nickname ? { nickname: input.nickname } : {}),
    };

    return runWithoutTenant(async () => {
      const connection = await this.db.marketplaceConnection.upsert({
        where: {
          companyId_marketplaceId_externalAccountId: {
            companyId: input.companyId,
            marketplaceId: input.marketplaceId,
            externalAccountId: input.tokens.externalAccountId,
          },
        },
        create: {
          companyId: input.companyId,
          marketplaceId: input.marketplaceId,
          externalAccountId: input.tokens.externalAccountId,
          ...shared,
        },
        update: shared,
        select: { id: true },
      });

      return connection.id;
    });
  }

  /** Marca a conexão como quebrada, para a dashboard avisar o administrador. */
  async markError(connectionId: string, reason: string): Promise<void> {
    await runWithoutTenant(async () => {
      await this.db.marketplaceConnection.update({
        where: { id: connectionId },
        data: { status: "ERROR", statusReason: reason.slice(0, 500) },
      });
    });
  }

  async saveCursor(connectionId: string, cursor: string | null): Promise<void> {
    await runWithoutTenant(async () => {
      await this.db.marketplaceConnection.update({
        where: { id: connectionId },
        data: { syncCursor: cursor, lastSyncAt: new Date() },
      });
    });
  }

  private toDomain(row: ConnectionRow): MarketplaceConnection {
    return {
      connectionId: row.id,
      companyId: row.companyId,
      marketplaceId: row.marketplaceId,
      externalAccountId: row.externalAccountId,
      timeZone: row.company.timezone,
      accessToken: this.vault.open({
        ciphertext: row.accessTokenCiphertext,
        iv: row.accessTokenIv,
        authTag: row.accessTokenAuthTag,
        keyVersion: row.keyVersion,
      }),
      ...(row.syncCursor ? { cursor: row.syncCursor } : {}),
    };
  }
}

// Chaves literais, não computadas: o Prisma valida o nome da coluna no tipo, e
// uma chave computada vira `string` e apaga essa checagem.
function accessColumns(sealed: SealedToken) {
  return {
    accessTokenCiphertext: sealed.ciphertext,
    accessTokenIv: sealed.iv,
    accessTokenAuthTag: sealed.authTag,
  };
}

function refreshColumns(sealed: SealedToken) {
  return {
    refreshTokenCiphertext: sealed.ciphertext,
    refreshTokenIv: sealed.iv,
    refreshTokenAuthTag: sealed.authTag,
  };
}
