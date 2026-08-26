import type { ActiveGoal, Goal, GoalHorizon, GoalRepository } from "@sld/application";
import type { MarketplaceId } from "@sld/domain";
import { toCents } from "../decimal";
import type { Database } from "../prisma-client";
import { runInTenantContext } from "../tenant/tenant-context";

/**
 * Metas por horizonte e por canal.
 *
 * A busca pega a meta **mais recente até** o período pedido, não a de data
 * exata. Uma meta vale a partir do dia em que foi definida e continua valendo
 * até alguém definir outra.
 *
 * **Isto reverte a decisão anterior**, que exigia data exata com o argumento de
 * que herdar a meta de ontem mostraria um alvo que ninguém definiu para hoje. O
 * argumento é bom no papel e falhou na prática pelo motivo oposto: ninguém
 * cadastra meta todo dia. O resultado observado era o painel abrir com o anel de
 * progresso, o "faltam R$ X" e a meta por canal vazios em quase todo dia —
 * justamente a metade da tela que existe para motivar. "Sem meta" ficou sendo a
 * regra, e não a exceção.
 *
 * A própria base já tinha diagnosticado essa doença num caso: a meta de 90 dias
 * usa trimestre de calendário em vez de janela móvel exatamente porque, com
 * período móvel, "uma meta definida hoje ficaria invisível amanhã". Aquilo foi
 * a cura local; isto é a geral.
 *
 * O histórico continua intacto: cada definição grava sua própria linha com seu
 * período, e a de um período passado permanece consultável.
 */
export class PrismaGoalRepository implements GoalRepository {
  constructor(private readonly db: Database) {}

  async findActive(
    companyId: string,
    horizon: GoalHorizon,
    period: string,
  ): Promise<Goal | undefined> {
    const row = await this.findRow(companyId, horizon, period, null);
    return row ? { targetCents: toCents(row.targetAmount) } : undefined;
  }

  async findActiveForMarketplace(
    companyId: string,
    marketplaceId: MarketplaceId,
    date: string,
  ): Promise<Goal | undefined> {
    const row = await this.findRow(companyId, "DAILY", date, marketplaceId);
    return row ? { targetCents: toCents(row.targetAmount) } : undefined;
  }

  async findActiveDetailed(
    companyId: string,
    horizon: GoalHorizon,
    date: string,
  ): Promise<ActiveGoal | undefined> {
    const row = await this.findRow(companyId, horizon, date, null);

    return row
      ? {
          id: row.id,
          type: horizon,
          targetCents: toCents(row.targetAmount),
          period: row.period.toISOString().slice(0, 10),
        }
      : undefined;
  }

  private async findRow(
    companyId: string,
    type: GoalHorizon,
    date: string,
    marketplaceId: MarketplaceId | null,
  ) {
    // O `await` aqui dentro é obrigatório, não estilo: `PrismaPromise` é lazy,
    // e sem aguardar dentro do próprio callback a extensão de tenant perde o
    // contexto antes de a consulta disparar de verdade (ver tenant-context.ts).
    return runInTenantContext({ companyId }, async () => {
      return await this.db.goal.findFirst({
        where: {
          type,
          scope: marketplaceId ? "MARKETPLACE" : "COMPANY",
          marketplaceId,
          active: true,
          // `lte` e não igualdade: a meta vale do dia em que foi definida em
          // diante. Nunca uma meta futura — cadastrar o alvo do mês que vem não
          // pode trocar o de hoje pelas costas de quem está olhando a tela.
          period: { lte: new Date(`${date}T00:00:00.000Z`) },
        },
        // A mais recente entre as que já valem. Sem esta ordenação o Prisma
        // devolveria uma qualquer, e o alvo mudaria sozinho entre dois renders.
        orderBy: { period: "desc" },
        select: { id: true, targetAmount: true, period: true },
      });
    });
  }
}
