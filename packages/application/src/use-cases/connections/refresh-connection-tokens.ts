import type { ConnectionWriter, Lock } from "../../ports/connection-writer";
import type { ProviderFactory } from "../../ports/provider-factory";

/** Renova com folga: um token que vence em 15 min já entra na fila. */
const REFRESH_WINDOW_MS = 15 * 60 * 1000;

/** Tempo máximo que uma renovação segura o lock antes de ser considerada morta. */
const LOCK_TTL_MS = 30_000;

export type RefreshOutcome = {
  refreshed: number;
  failed: number;
  skipped: number;
};

/**
 * Renova os tokens que estão para expirar.
 *
 * Cada conexão é renovada sob lock porque o refresh token do Mercado Livre é de
 * uso único: duas renovações concorrentes apresentam o mesmo token, a segunda é
 * recusada, e a conexão morre exigindo que o vendedor reconecte a conta na mão.
 * O lock é por conexão — empresas diferentes não esperam umas pelas outras.
 *
 * Uma falha marca a conexão como `ERROR` em vez de tentar para sempre: token
 * revogado do lado do marketplace não volta com repetição, e o administrador
 * precisa ver o problema na dashboard.
 */
export class RefreshConnectionTokens {
  constructor(
    private readonly connections: ConnectionWriter,
    private readonly providers: ProviderFactory,
    private readonly lock: Lock,
  ) {}

  async execute(now: Date = new Date()): Promise<RefreshOutcome> {
    const expiring = await this.connections.findExpiring(
      new Date(now.getTime() + REFRESH_WINDOW_MS),
    );

    const outcome: RefreshOutcome = { refreshed: 0, failed: 0, skipped: 0 };

    for (const connection of expiring) {
      const provider = await this.providers.forCompany(
        connection.companyId,
        connection.marketplaceId,
      );

      // Sem credencial configurada não há como renovar; a conexão fica como
      // está e a tela de integrações mostra o motivo.
      if (!provider) {
        outcome.skipped += 1;
        continue;
      }

      const executed = await this.lock.runExclusive(
        `refresh:${connection.connectionId}`,
        LOCK_TTL_MS,
        async () => {
          try {
            const tokens = await provider.refreshTokens({
              refreshToken: connection.refreshToken,
              externalAccountId: connection.externalAccountId,
            });
            await this.connections.saveTokens(connection.connectionId, tokens);
            return "refreshed" as const;
          } catch (error) {
            await this.connections.markError(
              connection.connectionId,
              error instanceof Error ? error.message : "falha desconhecida na renovação",
            );
            return "failed" as const;
          }
        },
      );

      // `undefined` significa que outra réplica já está renovando esta conexão.
      if (executed === undefined) outcome.skipped += 1;
      else if (executed === "refreshed") outcome.refreshed += 1;
      else outcome.failed += 1;
    }

    return outcome;
  }
}
