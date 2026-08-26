import { z } from "zod";

/**
 * Fotografia das métricas do dia.
 *
 * Todo valor monetário trafega em **centavos inteiros**: JSON não tem decimal
 * exato, e arredondar no transporte produziria totais que não fecham com o banco.
 */
export const orderSummarySchema = z.object({
  id: z.string(),
  externalId: z.string(),
  marketplaceId: z.string(),
  status: z.string(),
  grossAmountCents: z.number().int(),
  placedAt: z.iso.datetime(),
  itemCount: z.number().int().nonnegative(),
  title: z.string(),
});

export type OrderSummary = z.infer<typeof orderSummarySchema>;

export const liveMetricsSchema = z.object({
  /** Dia no fuso da empresa, `YYYY-MM-DD`. "Hoje" é o hoje dela, não o do servidor. */
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  revenueCents: z.number().int(),
  orders: z.number().int().nonnegative(),
  units: z.number().int(),
  avgTicketCents: z.number().int(),
  uniqueBuyers: z.number().int().nonnegative(),
  /** 24 posições, faturamento por hora local. */
  hourlyRevenueCents: z.array(z.number().int()).length(24),
  revenueByMarketplaceCents: z.record(z.string(), z.number().int()),
  /**
   * Recorte completo por canal, não só o faturamento.
   *
   * O painel compara Mercado Livre e Shopee lado a lado, e comparar só receita
   * esconde o que explica a diferença: um canal pode faturar mais com menos
   * pedidos e ticket maior. Sem isso, a tela precisaria dividir receita por
   * pedidos que ela não tem.
   */
  byMarketplace: z.record(
    z.string(),
    z.object({
      revenueCents: z.number().int(),
      orders: z.number().int(),
      units: z.number().int(),
      avgTicketCents: z.number().int(),
    }),
  ),
  topProducts: z.array(
    z.object({
      key: z.string(),
      title: z.string(),
      units: z.number().int(),
      revenueCents: z.number().int(),
    }),
  ),
  topCategories: z.array(
    z.object({
      name: z.string(),
      units: z.number().int(),
      revenueCents: z.number().int(),
    }),
  ),
  /** Milissegundos médios entre vendas. Ausente com menos de duas vendas. */
  avgTimeBetweenSalesMs: z.number().int().nullable(),
  /** Últimas vendas do dia, da mais recente para a mais antiga.
   *  Vive aqui — e não só no cliente — para que uma TV que reinicia não fique
   *  com o painel vazio até a próxima venda acontecer. */
  recentOrders: z.array(orderSummarySchema),
});

export type LiveMetrics = z.infer<typeof liveMetricsSchema>;

/**
 * Contexto de evolução lenta da dashboard.
 *
 * Meta do dia e faturamento de ontem não mudam a cada venda — viajam no tick de
 * reconciliação, e a TV combina com o faturamento ao vivo para desenhar
 * progresso e comparativo. Mandá-los junto de cada venda seria repetir dado
 * imutável no caminho mais quente do sistema.
 */
const periodComparisonSchema = z.object({
  revenueCents: z.number().int(),
  orders: z.number().int(),
  /** `false` quando não há snapshot daquele dia — a TV mostra "sem base". */
  known: z.boolean(),
});

export type PeriodComparison = z.infer<typeof periodComparisonSchema>;

/**
 * Um horizonte de meta: quanto se quer, quanto já se tem.
 *
 * `targetCents` nulo significa meta não definida — o painel escreve "não
 * definida" em vez de desenhar 0%, que sugeriria fracasso onde há só ausência
 * de alvo.
 */
const goalProgressSchema = z.object({
  targetCents: z.number().int().nullable(),
  achievedCents: z.number().int(),
  /** Rótulo do período, quando ajuda a situar. Ex.: "21/07 a 27/07", "julho". */
  periodLabel: z.string().optional(),
});

export type GoalProgressSnapshot = z.infer<typeof goalProgressSchema>;

export const dashboardContextSchema = z.object({
  /** Meta de faturamento do dia. Nulo quando a empresa não definiu nenhuma. */
  goalTargetCents: z.number().int().nullable(),
  /** Meta do mês, com o acumulado já apurado. */
  monthlyGoalTargetCents: z.number().int().nullable(),
  monthRevenueCents: z.number().int(),

  /**
   * Os quatro horizontes juntos.
   *
   * Cada um responde uma pergunta diferente: se hoje rendeu, se a semana está no
   * ritmo, se o mês fecha, e se o trimestre chega. Só o número do dia não
   * distingue um dia ruim de uma tendência ruim.
   */
  goals: z.object({
    daily: goalProgressSchema,
    weekly: goalProgressSchema,
    monthly: goalProgressSchema,
    quarterly: goalProgressSchema,
  }),

  /** Meta do dia por canal. Chave é o `MarketplaceId`. */
  marketplaceGoalTargetCents: z.record(z.string(), z.number().int()),

  yesterday: periodComparisonSchema,
  /** Mesmo dia da semana passada: comparar terça com terça, não com domingo. */
  lastWeek: periodComparisonSchema,
  /** Mesmo dia do mês anterior. */
  lastMonth: periodComparisonSchema,

  /** Projeção para o fim do dia na velocidade atual. */
  forecast: z.object({
    projectedCents: z.number().int(),
    ratePerHourCents: z.number().int(),
    /** `false` quando decorreu pouco do dia para extrapolar com sentido. */
    reliable: z.boolean(),
  }),
});

export type DashboardContext = z.infer<typeof dashboardContextSchema>;

const noComparison = (): PeriodComparison => ({ revenueCents: 0, orders: 0, known: false });

const noGoal = (): GoalProgressSnapshot => ({ targetCents: null, achievedCents: 0 });

export const emptyContext = (): DashboardContext => ({
  goalTargetCents: null,
  monthlyGoalTargetCents: null,
  monthRevenueCents: 0,
  goals: {
    daily: noGoal(),
    weekly: noGoal(),
    monthly: noGoal(),
    quarterly: noGoal(),
  },
  marketplaceGoalTargetCents: {},
  yesterday: noComparison(),
  lastWeek: noComparison(),
  lastMonth: noComparison(),
  forecast: { projectedCents: 0, ratePerHourCents: 0, reliable: false },
});

/**
 * Toda venda carrega as métricas já recalculadas.
 *
 * O cliente aplica o que recebe em vez de somar por conta própria — se cada tela
 * fizesse sua própria aritmética, duas TVs da mesma empresa acabariam mostrando
 * números diferentes.
 */
export const orderEventSchema = z.object({
  order: orderSummarySchema,
  metrics: liveMetricsSchema,
});

export type OrderEventPayload = z.infer<typeof orderEventSchema>;

/** Reconciliação periódica: estado completo, corrige qualquer divergência. */
export const metricsTickSchema = z.object({
  metrics: liveMetricsSchema,
  context: dashboardContextSchema,
});

export type MetricsTickPayload = z.infer<typeof metricsTickSchema>;

export const emptyMetrics = (date: string): LiveMetrics => ({
  date,
  revenueCents: 0,
  orders: 0,
  units: 0,
  avgTicketCents: 0,
  uniqueBuyers: 0,
  hourlyRevenueCents: Array.from({ length: 24 }, () => 0),
  revenueByMarketplaceCents: {},
  byMarketplace: {},
  topProducts: [],
  topCategories: [],
  avgTimeBetweenSalesMs: null,
  recentOrders: [],
});
