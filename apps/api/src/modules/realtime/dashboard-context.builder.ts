import { Inject, Injectable } from "@nestjs/common";
import type { GoalRepository, SnapshotRepository } from "@sld/application";
import { MARKETPLACE_IDS } from "@sld/domain";
import { emptyContext, type DashboardContext } from "@sld/contracts/realtime";
import { DateRange, forecastRevenue, Money, startOfDay, startOfNextDay } from "@sld/domain";
import { GOAL_REPOSITORY, SNAPSHOT_REPOSITORY } from "../ingestion/ingestion.tokens";

const DAY_MS = 24 * 60 * 60 * 1000;

/** Nomes dos trimestres civis, na ordem em que o mês inicial os identifica. */
const QUARTER_LABEL = ["1º trimestre", "2º trimestre", "3º trimestre", "4º trimestre"] as const;

/**
 * Monta o contexto de evolução lenta da dashboard.
 *
 * Comparativos saem de snapshots, não da tabela de pedidos: com uma TV por
 * empresa pedindo isto a cada 30 segundos, varrer pedidos para descobrir quanto
 * foi o mês passado seria a consulta mais cara do sistema, repetida sem parar.
 */
@Injectable()
export class DashboardContextBuilder {
  constructor(
    @Inject(SNAPSHOT_REPOSITORY) private readonly snapshots: SnapshotRepository,
    @Inject(GOAL_REPOSITORY) private readonly goals: GoalRepository,
  ) {}

  async build(input: {
    companyId: string;
    timeZone: string;
    today: string;
    revenueCentsToday: number;
    now: Date;
  }): Promise<DashboardContext> {
    const { companyId, timeZone, today, revenueCentsToday, now } = input;

    const yesterday = shiftDays(today, -1);
    // Mesmo dia da semana: comparar terça com terça. Comparar com "sete dias
    // atrás" seria o mesmo, mas o nome deixa a intenção explícita.
    const lastWeek = shiftDays(today, -7);
    const lastMonth = shiftMonth(today);

    const weekStart = startOfWeek(today);
    /**
     * Trimestre de calendário, e **não** uma janela móvel de 90 dias.
     *
     * Móvel não funciona para meta: o `period` é parte da chave que localiza a
     * meta gravada, e com `hoje - 89` ele muda todo dia. Uma meta definida hoje
     * ficaria invisível amanhã, e o painel voltaria a dizer "meta não definida"
     * sem que ninguém tivesse mexido nela.
     *
     * O trimestre também é como se define alvo de 90 dias na prática — janeiro
     * a março, abril a junho —, então o período estável é o mais fiel aos dois.
     */
    const quarterStart = startOfQuarter(today);

    const [
      summaries,
      dailyGoal,
      weeklyGoal,
      monthlyGoal,
      quarterlyGoal,
      monthRevenueCents,
      weekRevenueCents,
      quarterRevenueCents,
      marketplaceGoals,
    ] = await Promise.all([
      this.snapshots.summarize(companyId, [yesterday, lastWeek, lastMonth]),
      this.goals.findActive(companyId, "DAILY", today),
      this.goals.findActive(companyId, "WEEKLY", weekStart),
      this.goals.findActive(companyId, "MONTHLY", `${today.slice(0, 7)}-01`),
      this.goals.findActive(companyId, "QUARTERLY", quarterStart),
      // Exclui hoje dos totais de snapshot: a reconciliação horária grava o
      // snapshot do dia corrente, e somá-lo ao faturamento ao vivo logo abaixo
      // contaria o dia duas vezes — erro que cresce ao longo do dia e zera à
      // meia-noite, que é o padrão mais difícil de alguém notar na tela.
      this.snapshots.monthTotal(companyId, today.slice(0, 7), today),
      this.snapshots.rangeTotal(companyId, weekStart, today, today),
      this.snapshots.rangeTotal(companyId, quarterStart, today, today),
      this.marketplaceGoals(companyId, today),
    ]);

    const monthAchieved = monthRevenueCents + revenueCentsToday;
    const weekAchieved = weekRevenueCents + revenueCentsToday;
    const quarterAchieved = quarterRevenueCents + revenueCentsToday;

    const comparison = (date: string) => {
      const summary = summaries.get(date);
      return summary
        ? { revenueCents: summary.revenueCents, orders: summary.orders, known: true }
        : // Sem snapshot daquele dia a TV mostra "sem base", em vez de fingir zero.
          { revenueCents: 0, orders: 0, known: false };
    };

    return {
      ...emptyContext(),
      goalTargetCents: dailyGoal?.targetCents ?? null,
      monthlyGoalTargetCents: monthlyGoal?.targetCents ?? null,
      // O acumulado soma os dias já fechados mais o que já entrou hoje.
      monthRevenueCents: monthAchieved,
      goals: {
        daily: { targetCents: dailyGoal?.targetCents ?? null, achievedCents: revenueCentsToday },
        weekly: {
          targetCents: weeklyGoal?.targetCents ?? null,
          achievedCents: weekAchieved,
          periodLabel: `${shortDate(weekStart)} a ${shortDate(today)}`,
        },
        monthly: {
          targetCents: monthlyGoal?.targetCents ?? null,
          achievedCents: monthAchieved,
          periodLabel: monthLabel(today),
        },
        quarterly: {
          targetCents: quarterlyGoal?.targetCents ?? null,
          achievedCents: quarterAchieved,
          periodLabel: quarterLabel(quarterStart),
        },
      },
      marketplaceGoalTargetCents: marketplaceGoals,
      yesterday: comparison(yesterday),
      lastWeek: comparison(lastWeek),
      lastMonth: comparison(lastMonth),
      forecast: this.forecast(revenueCentsToday, timeZone, now),
    };
  }

  /** Meta do dia de cada canal implementado. Canal sem meta simplesmente não vem. */
  private async marketplaceGoals(
    companyId: string,
    today: string,
  ): Promise<Record<string, number>> {
    const found = await Promise.all(
      MARKETPLACE_IDS.map(async (id) => {
        const goal = await this.goals.findActiveForMarketplace(companyId, id, today);
        return goal ? ([id, goal.targetCents] as const) : undefined;
      }),
    );

    return Object.fromEntries(found.filter((entry) => entry !== undefined));
  }

  /** Projeção para o fim do dia, na velocidade observada até agora. */
  private forecast(
    revenueCents: number,
    timeZone: string,
    now: Date,
  ): DashboardContext["forecast"] {
    const day = DateRange.of(startOfDay(now, timeZone), startOfNextDay(now, timeZone));
    const result = forecastRevenue(Money.fromCents(revenueCents), day, now);

    return {
      projectedCents: result.projected.cents,
      ratePerHourCents: result.ratePerHour.cents,
      reliable: result.reliable,
    };
  }
}

/** Aritmética sobre a data civil da empresa, sem fuso: o dia já foi resolvido. */
function shiftDays(date: string, days: number): string {
  const shifted = new Date(`${date}T12:00:00.000Z`).getTime() + days * DAY_MS;
  return new Date(shifted).toISOString().slice(0, 10);
}

/** Segunda-feira da semana que contém a data. */
function startOfWeek(date: string): string {
  const at = new Date(`${date}T12:00:00.000Z`);
  // `getUTCDay()` devolve 0 para domingo; a semana começa na segunda.
  const weekday = (at.getUTCDay() + 6) % 7;
  return shiftDays(date, -weekday);
}

/** Primeiro dia do trimestre de calendário que contém a data. */
function startOfQuarter(date: string): string {
  const [year, month] = date.split("-");
  const primeiroMes = Math.floor((Number(month) - 1) / 3) * 3 + 1;
  return `${year}-${String(primeiroMes).padStart(2, "0")}-01`;
}

/** `2026-07-01` → `3º trimestre`. */
function quarterLabel(quarterStart: string): string {
  const mes = Number(quarterStart.split("-")[1]);
  return QUARTER_LABEL[Math.floor((mes - 1) / 3)] ?? "trimestre";
}

/** `2026-07-21` → `21/07`. */
function shortDate(date: string): string {
  const [, month, day] = date.split("-");
  return `${day}/${month}`;
}

const MONTHS = [
  "janeiro",
  "fevereiro",
  "março",
  "abril",
  "maio",
  "junho",
  "julho",
  "agosto",
  "setembro",
  "outubro",
  "novembro",
  "dezembro",
];

function monthLabel(date: string): string {
  const month = Number(date.slice(5, 7));
  return MONTHS[month - 1] ?? date.slice(0, 7);
}

/**
 * Mesmo dia do mês anterior.
 *
 * Dia 31 em mês curto retrocede para o último dia existente — 31/03 compara com
 * 28/02, não com 03/03, que é o que `setUTCMonth` faria sozinho.
 */
function shiftMonth(date: string): string {
  const [year, month, day] = date.split("-").map(Number) as [number, number, number];
  const previousMonth = month === 1 ? 12 : month - 1;
  const previousYear = month === 1 ? year - 1 : year;
  const lastDay = new Date(Date.UTC(previousYear, previousMonth, 0)).getUTCDate();

  return `${previousYear}-${String(previousMonth).padStart(2, "0")}-${String(
    Math.min(day, lastDay),
  ).padStart(2, "0")}`;
}
