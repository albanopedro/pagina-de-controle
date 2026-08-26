import type { DashboardContext, LiveMetrics } from "@sld/contracts/realtime";
import { calculateGoalProgress, compare, Money } from "@sld/domain";
import Link from "next/link";
import { TrendChart, type TrendPoint } from "@/components/charts/trend-chart";
import { DeltaBadge } from "@/components/design-system/delta-badge";
import { GoalProgress } from "@/components/design-system/goal-progress";
import { RankingList } from "@/components/design-system/ranking-list";
import { Stat } from "@/components/design-system/stat";
import { StatStrip } from "@/components/design-system/stat-strip";
import { callApi } from "@/lib/api-client";
import { getCompany } from "@/lib/company";
import { formatInteger, formatInterval, formatMoney } from "@/lib/format";

export const dynamic = "force-dynamic";

/** Espelha `MetricsReader.readDashboard` do serviço Nest. */
type DashboardState = { metrics: LiveMetrics; context: DashboardContext };

/**
 * Resumo do dia no painel desktop.
 *
 * Mesma leitura da TV (`MetricsReader.readDashboard`), mas por HTTP em vez de
 * socket: a página é Server Component e recarrega a cada navegação, como
 * Vendas e Produtos. Quem precisa do número mudando sem recarregar é a TV —
 * é para isso que o modo dela existe.
 */
export default async function OverviewPage() {
  const company = await getCompany();
  const { currency } = company;
  const { metrics, context } = await callApi<DashboardState>("/dashboard");

  const dailyProgress = context.goalTargetCents
    ? calculateGoalProgress(
        Money.fromCents(metrics.revenueCents),
        Money.fromCents(context.goalTargetCents),
      )
    : undefined;

  const monthlyProgress = context.monthlyGoalTargetCents
    ? calculateGoalProgress(
        Money.fromCents(context.monthRevenueCents),
        Money.fromCents(context.monthlyGoalTargetCents),
      )
    : undefined;

  const versusYesterday = compare(
    Money.fromCents(metrics.revenueCents),
    Money.fromCents(context.yesterday.revenueCents),
  );

  const trend: TrendPoint[] = metrics.hourlyRevenueCents.map((cents, hour) => ({
    hour: String(hour).padStart(2, "0"),
    hoje: cents,
  }));

  return (
    <div className="flex flex-col gap-8">
      <header className="space-y-2">
        <h1 className="text-3xl font-bold tracking-tight">Visão geral</h1>
        <p className="text-content-secondary">{company.name} · hoje</p>
      </header>

      <section className="border-border-subtle bg-surface-1 flex flex-col gap-8 rounded-xl border p-6">
        <Stat
          label="Faturamento hoje"
          value={formatMoney(metrics.revenueCents, currency)}
          tone="brand"
          hint={
            context.yesterday.known ? (
              <DeltaBadge
                direction={versusYesterday.direction}
                changePercent={versusYesterday.changePercent}
                label="vs ontem"
              />
            ) : undefined
          }
        />

        <StatStrip
          items={[
            { label: "Pedidos", value: formatInteger(metrics.orders) },
            { label: "Ticket médio", value: formatMoney(metrics.avgTicketCents, currency) },
            { label: "Unidades", value: formatInteger(metrics.units) },
            { label: "Compradores", value: formatInteger(metrics.uniqueBuyers) },
            { label: "Entre vendas", value: formatInterval(metrics.avgTimeBetweenSalesMs) },
            {
              label: "Projeção do dia",
              // Sem confiabilidade a projeção some: extrapolar uma venda das
              // 00h05 para o dia inteiro produziria um número inventado.
              value: context.forecast.reliable
                ? formatMoney(context.forecast.projectedCents, currency)
                : "—",
            },
          ]}
        />
      </section>

      <section className="border-border-subtle bg-surface-1 rounded-xl border p-6">
        <SectionTitle>Vendas por hora</SectionTitle>
        <TrendChart data={trend} height={260} currency={currency} />
      </section>

      <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-4">
        <section className="border-border-subtle bg-surface-1 space-y-6 rounded-xl border p-6">
          {dailyProgress || monthlyProgress ? (
            <>
              {dailyProgress && context.goalTargetCents ? (
                <div>
                  <SectionTitle>Meta do dia</SectionTitle>
                  <GoalProgress
                    achievedCents={metrics.revenueCents}
                    targetCents={context.goalTargetCents}
                    percentage={dailyProgress.percentage.value}
                    currency={currency}
                  />
                </div>
              ) : null}

              {monthlyProgress && context.monthlyGoalTargetCents ? (
                <div>
                  <SectionTitle>Meta do mês</SectionTitle>
                  <GoalProgress
                    achievedCents={context.monthRevenueCents}
                    targetCents={context.monthlyGoalTargetCents}
                    percentage={monthlyProgress.percentage.value}
                    currency={currency}
                  />
                </div>
              ) : null}
            </>
          ) : (
            <>
              <SectionTitle>Metas</SectionTitle>
              <p className="text-content-secondary text-sm">
                Nenhuma meta definida.{" "}
                <Link href="/goals" className="text-brand underline">
                  Definir agora
                </Link>
                .
              </p>
            </>
          )}
        </section>

        <section className="border-border-subtle bg-surface-1 rounded-xl border p-6">
          <SectionTitle>Comparativos</SectionTitle>
          <Comparisons revenueCents={metrics.revenueCents} context={context} currency={currency} />
        </section>

        <section className="border-border-subtle bg-surface-1 rounded-xl border p-6">
          <SectionTitle>Mais vendidos</SectionTitle>
          <RankingList
            limit={5}
            items={metrics.topProducts.map((product) => ({
              id: product.key,
              title: product.title,
              value: `${formatInteger(product.units)} un.`,
            }))}
          />
        </section>

        <section className="border-border-subtle bg-surface-1 rounded-xl border p-6">
          <SectionTitle>Últimas vendas</SectionTitle>
          <RecentSales orders={metrics.recentOrders} currency={currency} />
        </section>
      </div>
    </div>
  );
}

function RecentSales({
  orders,
  currency,
}: {
  orders: { id: string; title: string; grossAmountCents: number }[];
  currency: string;
}) {
  if (orders.length === 0) {
    return <p className="text-content-secondary text-sm">Nenhuma venda ainda hoje.</p>;
  }

  return (
    <ul className="divide-border-subtle divide-y">
      {orders.slice(0, 5).map((order) => (
        <li key={order.id} className="flex items-center justify-between gap-4 py-2.5 text-sm">
          <span className="truncate">{order.title}</span>
          <span className="tabular text-brand shrink-0 font-semibold">
            {formatMoney(order.grossAmountCents, currency)}
          </span>
        </li>
      ))}
    </ul>
  );
}

function Comparisons({
  revenueCents,
  context,
  currency,
}: {
  revenueCents: number;
  context: DashboardState["context"];
  currency: string;
}) {
  const rows = [
    { label: "Ontem", period: context.yesterday },
    { label: "Semana passada", period: context.lastWeek },
    { label: "Mês anterior", period: context.lastMonth },
  ];

  return (
    <ul className="divide-border-subtle divide-y">
      {rows.map(({ label, period }) => {
        const result = compare(Money.fromCents(revenueCents), Money.fromCents(period.revenueCents));

        return (
          <li key={label} className="flex items-center justify-between gap-4 py-2.5 text-sm">
            <span className="text-content-secondary">{label}</span>
            {period.known ? (
              <span className="flex items-center gap-3">
                <span className="tabular">{formatMoney(period.revenueCents, currency)}</span>
                <DeltaBadge direction={result.direction} changePercent={result.changePercent} />
              </span>
            ) : (
              // Honesto: sem snapshot daquele dia não existe base de comparação.
              <span className="text-content-secondary">sem base</span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <h2 className="text-content-secondary mb-4 text-sm font-medium tracking-[0.14em] uppercase">
      {children}
    </h2>
  );
}
