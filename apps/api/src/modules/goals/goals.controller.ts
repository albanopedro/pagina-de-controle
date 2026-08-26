import { Controller, Get, Inject, Put } from "@nestjs/common";
import type { GoalRepository } from "@sld/application";
import { dayKey } from "@sld/domain";
import {
  runInTenantContext,
  runWithoutTenant,
  type Database,
  type CurrentCompany,
} from "@sld/infrastructure";
import { z } from "zod";
import { ZodBody } from "../../shared/zod.pipe";
import { AuditService } from "../audit/audit.service";
import { CURRENT_COMPANY } from "../tenant/tenant.tokens";
import { DATABASE } from "../database/database.module";
import { GOAL_REPOSITORY } from "../ingestion/ingestion.tokens";

const setGoalSchema = z.object({
  /** Valor em centavos: o cliente nunca manda decimal para o servidor. */
  targetCents: z.number().int().positive().max(1_000_000_000),
  type: z.enum(["DAILY", "WEEKLY", "MONTHLY", "QUARTERLY"]).default("DAILY"),
});

type GoalTypeInput = z.infer<typeof setGoalSchema>["type"];

/**
 * Primeiro dia do período, na mesma régua que o painel usa para **ler**.
 *
 * O `period` é parte da chave que localiza a meta gravada, então escrita e
 * leitura precisam concordar exatamente. Enquanto isto só cobria dia e mês, os
 * cartões de meta semanal e trimestral do Monitor Geral não tinham caminho de
 * escrita nenhum: exibiam "meta não definida" para sempre.
 */
function inicioDoPeriodo(type: GoalTypeInput, today: string): string {
  switch (type) {
    case "DAILY":
      return today;
    case "WEEKLY":
      return segundaFeiraDe(today);
    case "MONTHLY":
      return `${today.slice(0, 7)}-01`;
    case "QUARTERLY":
      return inicioDoTrimestre(today);
  }
}

/** Segunda-feira da semana que contém a data. Espelha o leitor do painel. */
function segundaFeiraDe(date: string): string {
  const at = new Date(`${date}T12:00:00.000Z`);
  // `getUTCDay()` devolve 0 para domingo; a semana começa na segunda.
  const diaDaSemana = (at.getUTCDay() + 6) % 7;
  at.setUTCDate(at.getUTCDate() - diaDaSemana);
  return at.toISOString().slice(0, 10);
}

/** Primeiro dia do trimestre civil. Trimestre corrido não serve para meta. */
function inicioDoTrimestre(date: string): string {
  const [year, month] = date.split("-");
  const primeiroMes = Math.floor((Number(month) - 1) / 3) * 3 + 1;
  return `${year}-${String(primeiroMes).padStart(2, "0")}-01`;
}

@Controller("goals")
export class GoalsController {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly audit: AuditService,
    @Inject(CURRENT_COMPANY) private readonly company: CurrentCompany,
    @Inject(GOAL_REPOSITORY) private readonly goals: GoalRepository,
  ) {}

  @Get()
  async current() {
    const companyId = await this.company.id();
    const today = await this.todayFor(companyId);

    /**
     * A meta vigente de cada horizonte — não necessariamente a de hoje.
     *
     * Passa por `findActiveDetailed`, o mesmo caminho que o Monitor Geral e a
     * TV usam para ler meta, em vez de filtrar por período exato aqui dentro.
     * As duas consultas já divergiram uma vez: quando a leitura passou a
     * aceitar "a mais recente até hoje", esta tela ficou para trás, ainda
     * exigindo período exato — e passou a mostrar "meta não definida" para um
     * alvo que a TV, ao lado, mostrava certo.
     */
    const metas = await Promise.all(
      (["DAILY", "WEEKLY", "MONTHLY", "QUARTERLY"] as const).map((type) =>
        this.goals.findActiveDetailed(companyId, type, today),
      ),
    );

    return metas.filter((meta) => meta !== undefined);
  }

  @Put()
  async set(@ZodBody(setGoalSchema) body: z.infer<typeof setGoalSchema>) {
    const period = await this.periodFor(await this.company.id(), body.type);
    const targetAmount = (body.targetCents / 100).toFixed(2);

    const goal = await runInTenantContext({ companyId: await this.company.id() }, async () =>
      // Numa transação: a unicidade da meta por empresa vive num índice parcial
      // (`goals_company_scope_unique`), que o Prisma não expõe como chave e por
      // isso impede o `upsert`. Com `findFirst` e `create` soltos, dois PUT
      // concorrentes ou criavam duas metas ou estouravam o índice — e a segunda
      // resposta era um 500 sem explicação para quem só clicou em "Salvar".
      this.db.$transaction(async (tx) => {
        const existing = await tx.goal.findFirst({
          where: { type: body.type, marketplaceId: null, period },
          select: { id: true },
        });

        if (existing) {
          return tx.goal.update({
            where: { id: existing.id },
            data: { targetAmount, active: true },
            select: { id: true },
          });
        }

        return tx.goal.create({
          data: {
            companyId: await this.company.id(),
            type: body.type,
            scope: "COMPANY",
            targetAmount,
            period,
          },
          select: { id: true },
        });
      }),
    );

    await this.audit.record({
      action: "goal.set",
      entity: "Goal",
      entityId: goal.id,
      diff: { type: body.type, targetCents: body.targetCents },
    });

    return { id: goal.id, targetCents: body.targetCents, type: body.type };
  }

  /**
   * "Hoje" no fuso da empresa, não no do servidor.
   *
   * Definir ou ler a meta às 22h em São Paulo apontaria para o dia seguinte se
   * usássemos UTC.
   */
  private async todayFor(companyId: string): Promise<string> {
    const company = await runWithoutTenant(() =>
      this.db.company.findUnique({ where: { id: companyId }, select: { timezone: true } }),
    );

    const timeZone = company?.timezone ?? "America/Sao_Paulo";
    return dayKey(new Date(), timeZone);
  }

  /** Período no fuso da empresa — o primeiro dia do horizonte que contém hoje. */
  private async periodFor(companyId: string, type: GoalTypeInput): Promise<Date> {
    const today = await this.todayFor(companyId);
    return new Date(`${inicioDoPeriodo(type, today)}T00:00:00.000Z`);
  }
}
