import { Controller, Delete, Get, Inject, NotFoundException, Param } from "@nestjs/common";
import { marketplaceLabel, MARKETPLACE_IDS, type MarketplaceId } from "@sld/domain";
import type { CredentialAwareProviderFactory, CurrentCompany, Database } from "@sld/infrastructure";
import { AuditService } from "../audit/audit.service";
import { DATABASE } from "../database/database.module";
import { PROVIDER_FACTORY } from "../ingestion/ingestion.tokens";
import { CURRENT_COMPANY } from "../tenant/tenant.tokens";

/**
 * Situação em que a tela precisa colocar cada canal.
 *
 * Vem daqui, e não da tela, porque derivá-la exige saber coisas que só o
 * servidor sabe: quando o token vence e se o backfill inicial já terminou.
 */
export type IntegrationState =
  "conectado" | "desconectado" | "token_expirado" | "sincronizando" | "sem_credencial";

export type IntegrationCard = {
  marketplaceId: MarketplaceId;
  label: string;
  state: IntegrationState;
  /** De onde sai a credencial da aplicação: da empresa, da plataforma, ou de lugar nenhum. */
  credentialSource: "company" | "platform" | "none";
  connectionId: string | null;
  /** Conta do vendedor no marketplace, quando conectada. */
  externalAccountId: string | null;
  lastSyncAt: string | null;
  expiresAt: string | null;
  statusReason: string | null;
};

/**
 * Integrações de marketplace.
 *
 * Nenhum campo de token sai daqui — nem cifrado. A tela precisa saber qual conta
 * está conectada e se ela está saudável, e mais nada.
 *
 * A resposta é por **canal**, não por conexão: a tela mostra um cartão por
 * marketplace, e um canal sem conexão nenhuma ainda precisa aparecer com o
 * botão de conectar.
 */
@Controller("connections")
export class ConnectionsController {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(PROVIDER_FACTORY) private readonly providers: CredentialAwareProviderFactory,
    private readonly audit: AuditService,
    @Inject(CURRENT_COMPANY) private readonly company: CurrentCompany,
  ) {}

  @Get()
  async list(): Promise<{ integrations: IntegrationCard[] }> {
    const companyId = await this.company.id();

    // O `TenantInterceptor` já abriu o contexto da empresa.
    const connections = await this.db.marketplaceConnection.findMany({
      select: {
        id: true,
        marketplaceId: true,
        externalAccountId: true,
        status: true,
        statusReason: true,
        expiresAt: true,
        lastSyncAt: true,
        createdAt: true,
      },
      orderBy: { createdAt: "desc" },
    });

    const implemented = new Set(this.providers.implemented());

    // O simulador fica de fora: é ferramenta de desenvolvimento, não um canal
    // que alguém conecta pela tela.
    const channels = MARKETPLACE_IDS.filter((id) => implemented.has(id) && id !== "FAKE");

    return {
      integrations: await Promise.all(
        channels.map(async (marketplaceId) => {
          const connection = connections.find(
            (candidate) =>
              candidate.marketplaceId === marketplaceId && candidate.status !== "REVOKED",
          );
          const credentialSource = await this.providers.originFor(companyId, marketplaceId);

          return {
            marketplaceId,
            label: marketplaceLabel(marketplaceId),
            state: stateOf(connection, credentialSource),
            credentialSource,
            connectionId: connection?.id ?? null,
            externalAccountId: connection?.externalAccountId ?? null,
            lastSyncAt: connection?.lastSyncAt?.toISOString() ?? null,
            expiresAt: connection?.expiresAt?.toISOString() ?? null,
            statusReason: connection?.statusReason ?? null,
          };
        }),
      ),
    };
  }

  @Delete(":id")
  async disconnect(@Param("id") id: string) {
    const connection = await this.db.marketplaceConnection.findUnique({
      where: { id },
      select: { id: true, marketplaceId: true },
    });

    if (!connection) throw new NotFoundException("Conexão não encontrada");

    // Revogar em vez de apagar: os pedidos já ingeridos continuam existindo, e
    // apagar a conexão levaria o histórico junto pela cascata.
    await this.db.marketplaceConnection.update({
      where: { id },
      data: { status: "REVOKED", statusReason: "Desconectada pela tela de Integrações" },
    });

    await this.audit.record({
      action: "connection.revoked",
      entity: "MarketplaceConnection",
      entityId: id,
      diff: { marketplaceId: connection.marketplaceId },
    });

    return { revoked: true };
  }
}

/**
 * Em que estado o cartão deve aparecer.
 *
 * "Sincronizando" não é um status do banco: é uma conexão ativa que ainda não
 * registrou sincronização nenhuma — ou seja, o backfill dos 30 dias disparado
 * logo após conectar ainda está rodando. Sem isso, quem acabou de conectar veria
 * "conectado" e uma dashboard vazia, sem saber se deu certo ou se travou.
 */
function stateOf(
  connection: { status: string; expiresAt: Date | null; lastSyncAt: Date | null } | undefined,
  credentialSource: "company" | "platform" | "none",
): IntegrationState {
  if (!connection) return credentialSource === "none" ? "sem_credencial" : "desconectado";

  if (connection.status === "EXPIRED") return "token_expirado";
  if (connection.status === "ERROR") return "token_expirado";
  if (connection.expiresAt && connection.expiresAt.getTime() <= Date.now()) {
    return "token_expirado";
  }
  if (!connection.lastSyncAt) return "sincronizando";

  return "conectado";
}
