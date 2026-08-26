"use client";

import type { DashboardContext } from "@sld/contracts/realtime";
import { calculateGoalProgress, compare, Money } from "@sld/domain";
import { useEffect, useMemo, useRef, useState } from "react";
import { TrendChart, type TrendPoint } from "@/components/charts/trend-chart";
import { DeltaBadge } from "@/components/design-system/delta-badge";
import { GoalProgress } from "@/components/design-system/goal-progress";
import { RankingList } from "@/components/design-system/ranking-list";
import { Stat } from "@/components/design-system/stat";
import { StatStrip } from "@/components/design-system/stat-strip";
import { TvShell } from "@/components/layout/tv-shell";
import { usePanelRotation } from "@/hooks/use-panel-rotation";
import { useRealtime } from "@/hooks/use-realtime";
import { useSaleSound } from "@/hooks/use-sale-sound";
import { formatInteger, formatInterval, formatMoney, formatTime } from "@/lib/format";
import { MARKETPLACE_LABEL } from "@/lib/marketplace";
import { useRealtimeStore } from "@/stores/realtime.store";

/** O gateway manda `connecting` antes do primeiro tick; a TV mostra "conectando". */
const CONNECTION_LABEL = {
  connecting: "reconnecting",
  online: "online",
  reconnecting: "reconnecting",
  offline: "offline",
} as const;

/** Quanto tempo uma venda nova fica destacada. */
const HIGHLIGHT_MS = 6_000;

export function LiveTv({
  companyName,
  currency,
  timeZone,
  saleSound,
  panelRotationSeconds,
}: {
  companyName: string;
  /** Moeda da empresa — a TV não consulta nada depois de montar. */
  currency: string;
  /** Fuso da empresa: o relógio precisa ser o do local, não o do servidor. */
  timeZone: string;
  /** Preferência de som salva em Configurações; o botão ainda permite ligar/desligar. */
  saleSound: boolean;
  /** Rotação de painel salva em Configurações. */
  panelRotationSeconds: number;
}) {
  useRealtime();

  const status = useRealtimeStore((state) => state.status);
  const metrics = useRealtimeStore((state) => state.metrics);
  const context = useRealtimeStore((state) => state.context);
  const recentOrders = useRealtimeStore((state) => state.recentOrders);
  const lastUpdateAt = useRealtimeStore((state) => state.lastUpdateAt);
  const lastSale = useRealtimeStore((state) => state.lastSale);

  const clock = useClock(timeZone);
  const [soundOn, setSoundOn] = useState(saleSound);
  const playSale = useSaleSound(soundOn);
  const highlighted = useSaleHighlight(lastSale?.at, playSale);

  // Cada painel só entra na rotação quando tem conteúdo. Girar para uma tela
  // vazia é pior do que não girar.
  //
  // Memoizado porque esta árvore re-renderiza a cada segundo por causa do
  // relógio: sem isto, `usePanelRotation` recebe um comprimento recalculado
  // 86.400 vezes por dia para um valor que muda a cada venda.
  const panels = useMemo(
    () => [
      "vendas" as const,
      ...(Object.keys(metrics.revenueByMarketplaceCents).length > 1 ? (["canais"] as const) : []),
      ...(context.yesterday.known || context.lastWeek.known || context.lastMonth.known
        ? (["comparativos"] as const)
        : []),
      ...(metrics.topCategories.length > 0 ? (["categorias"] as const) : []),
    ],
    [metrics.revenueByMarketplaceCents, metrics.topCategories, context],
  );
  // Os segundos vêm de Configurações — a rotação do painel é preferência da
  // empresa, não uma constante do código. A conversão para milissegundos é
  // obrigatória: o hook recebe `intervalMs`, e passar os segundos crus faria a
  // tela piscar ~50 vezes por segundo em vez de girar a cada 20s.
  const panel = panels[usePanelRotation(panels.length, panelRotationSeconds * 1000)] ?? "vendas";

  const progress = context.goalTargetCents
    ? calculateGoalProgress(
        Money.fromCents(metrics.revenueCents),
        Money.fromCents(context.goalTargetCents),
      )
    : undefined;

  const versusYesterday = compare(
    Money.fromCents(metrics.revenueCents),
    Money.fromCents(context.yesterday.revenueCents),
  );

  // Array novo a cada render seria array novo a cada segundo — e o Recharts
  // trata identidade nova como dado novo, refazendo o diff de 24 pontos numa
  // tela que fica ligada por semanas.
  const trend: TrendPoint[] = useMemo(
    () =>
      metrics.hourlyRevenueCents.map((cents, hour) => ({
        hour: String(hour).padStart(2, "0"),
        hoje: cents,
      })),
    [metrics.hourlyRevenueCents],
  );

  return (
    <TvShell
      companyName={companyName}
      clock={clock}
      connection={CONNECTION_LABEL[status]}
      lastUpdatedAt={lastUpdateAt ? formatTime(new Date(lastUpdateAt), timeZone) : undefined}
      soundOn={soundOn}
      onToggleSound={() => setSoundOn((on) => !on)}
    >
      <div className="grid h-full min-h-0 grid-cols-3 grid-rows-[minmax(0,1fr)_minmax(0,1fr)] gap-6">
        <section
          className={`bg-surface-1 row-span-2 flex min-h-0 flex-col justify-center gap-10 overflow-hidden rounded-2xl border p-7 transition-colors duration-700 ${
            highlighted ? "border-brand" : "border-border-subtle"
          }`}
        >
          <Stat
            label="Faturamento hoje"
            value={formatMoney(metrics.revenueCents, currency)}
            density="tv"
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
            density="tv"
            items={[
              { label: "Pedidos", value: formatInteger(metrics.orders) },
              { label: "Ticket médio", value: formatMoney(metrics.avgTicketCents, currency) },
              { label: "Unidades", value: formatInteger(metrics.units) },
              { label: "Compradores", value: formatInteger(metrics.uniqueBuyers) },
              {
                label: "Entre vendas",
                value: formatInterval(metrics.avgTimeBetweenSalesMs),
              },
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

        <section className="border-border-subtle bg-surface-1 col-span-2 flex min-h-0 flex-col overflow-hidden rounded-2xl border p-7">
          <SectionTitle>Vendas por hora</SectionTitle>
          <div className="min-h-0 flex-1">
            <TrendChart data={trend} density="tv" height="fill" currency={currency} />
          </div>
        </section>

        <section className="border-border-subtle bg-surface-1 flex min-h-0 flex-col overflow-hidden rounded-2xl border p-7">
          <SectionTitle>{PANEL_TITLE[panel]}</SectionTitle>

          {panel === "vendas" ? (
            <RecentSales
              orders={recentOrders}
              highlightedId={highlighted ? lastSale?.order.id : undefined}
              currency={currency}
            />
          ) : null}

          {panel === "canais" ? (
            <ChannelBreakdown revenue={metrics.revenueByMarketplaceCents} currency={currency} />
          ) : null}

          {panel === "comparativos" ? (
            <Comparisons
              revenueCents={metrics.revenueCents}
              context={context}
              currency={currency}
            />
          ) : null}

          {panel === "categorias" ? (
            <div className="mt-2 min-h-0 flex-1 overflow-hidden">
              <RankingList
                density="tv"
                limit={4}
                items={metrics.topCategories.map((category) => ({
                  id: category.name,
                  title: category.name,
                  value: `${formatInteger(category.units)} un.`,
                }))}
              />
            </div>
          ) : null}
        </section>

        <section className="border-border-subtle bg-surface-1 flex min-h-0 flex-col overflow-hidden rounded-2xl border p-7">
          {progress && context.goalTargetCents ? (
            <>
              <SectionTitle>Meta do dia</SectionTitle>
              <GoalProgress
                density="tv"
                achievedCents={metrics.revenueCents}
                targetCents={context.goalTargetCents}
                percentage={progress.percentage.value}
                currency={currency}
              />
            </>
          ) : (
            <>
              <SectionTitle>Mais vendidos</SectionTitle>
              <div className="mt-2 min-h-0 flex-1 overflow-hidden">
                <RankingList
                  density="tv"
                  limit={4}
                  items={metrics.topProducts.map((product) => ({
                    id: product.key,
                    title: product.title,
                    value: `${formatInteger(product.units)} un.`,
                  }))}
                />
              </div>
            </>
          )}
        </section>
      </div>
    </TvShell>
  );
}

function RecentSales({
  orders,
  highlightedId,
  currency,
}: {
  orders: { id: string; title: string; grossAmountCents: number }[];
  highlightedId?: string | undefined;
  currency: string;
}) {
  if (orders.length === 0) {
    return (
      <p className="text-content-secondary mt-6 text-2xl">Aguardando a primeira venda do dia…</p>
    );
  }

  return (
    <ul data-testid="recent-sales" className="mt-2 min-h-0 flex-1 space-y-3 overflow-hidden">
      {orders.slice(0, 5).map((order) => (
        <li
          key={order.id}
          className={`border-border-subtle flex items-center justify-between gap-6 border-b pb-3 text-2xl transition-colors duration-500 last:border-0 ${
            order.id === highlightedId ? "text-brand" : ""
          }`}
        >
          <span className="truncate">{order.title}</span>
          <span className="tabular text-brand shrink-0 font-bold">
            {formatMoney(order.grossAmountCents, currency)}
          </span>
        </li>
      ))}
    </ul>
  );
}

function ChannelBreakdown({
  revenue,
  currency,
}: {
  revenue: Record<string, number>;
  currency: string;
}) {
  const entries = Object.entries(revenue).sort(([, a], [, b]) => b - a);
  const total = entries.reduce((sum, [, cents]) => sum + cents, 0);

  return (
    <ul className="mt-2 min-h-0 flex-1 space-y-4 overflow-hidden">
      {entries.slice(0, 4).map(([marketplaceId, cents]) => (
        <li key={marketplaceId} className="space-y-2">
          <div className="flex items-baseline justify-between gap-6 text-2xl">
            <span>{MARKETPLACE_LABEL[marketplaceId] ?? marketplaceId}</span>
            <span className="tabular text-brand font-bold">{formatMoney(cents, currency)}</span>
          </div>
          <div className="bg-surface-2 h-2 overflow-hidden rounded-full">
            <div
              className="bg-brand h-full rounded-full transition-[width] duration-700"
              style={{ width: `${total > 0 ? Math.round((cents / total) * 100) : 0}%` }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}

const PANEL_TITLE = {
  vendas: "Últimas vendas",
  canais: "Faturamento por canal",
  comparativos: "Comparativos",
  categorias: "Categorias mais vendidas",
} as const;

function Comparisons({
  revenueCents,
  context,
  currency,
}: {
  revenueCents: number;
  context: DashboardContext;
  currency: string;
}) {
  const rows = [
    { label: "Ontem", period: context.yesterday },
    { label: "Semana passada", period: context.lastWeek },
    { label: "Mês anterior", period: context.lastMonth },
  ];

  return (
    <ul className="mt-2 min-h-0 flex-1 space-y-5 overflow-hidden">
      {rows.map(({ label, period }) => {
        const result = compare(Money.fromCents(revenueCents), Money.fromCents(period.revenueCents));

        return (
          <li key={label} className="space-y-1">
            <div className="flex items-baseline justify-between gap-4 text-xl">
              <span className="text-content-secondary">{label}</span>
              {period.known ? (
                <DeltaBadge direction={result.direction} changePercent={result.changePercent} />
              ) : (
                // Honesto: sem snapshot daquele dia não existe base de comparação.
                <span className="text-content-secondary text-base">sem base</span>
              )}
            </div>
            {period.known ? (
              <p className="tabular text-2xl">{formatMoney(period.revenueCents, currency)}</p>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <h2 className="text-content-secondary mb-2 shrink-0 text-xl font-medium tracking-[0.14em] uppercase">
      {children}
    </h2>
  );
}

/** Renderizado só no cliente: a hora do servidor divergiria na hidratação. */
function useClock(timeZone: string): string {
  const [clock, setClock] = useState("--:--");

  useEffect(() => {
    const tick = () => setClock(formatTime(new Date(), timeZone));
    tick();
    const id = setInterval(tick, 1_000);
    return () => clearInterval(id);
  }, [timeZone]);

  return clock;
}

/**
 * Destaca a venda recém-chegada por alguns segundos e toca o som.
 *
 * O temporizador é substituído a cada venda: sem isso, vendas em sequência
 * deixariam temporizadores acumulados — e numa TV ligada o dia inteiro isso
 * vira vazamento.
 *
 * **O gatilho é `saleAt`, e só ele.** `play` viaja por ref de propósito: é a
 * ferramenta que o efeito usa, não o motivo de ele rodar. Quando estava no
 * array de dependências, qualquer render da TV — e o relógio produz um por
 * segundo — refazia o efeito, tocando o acorde de novo e reiniciando o
 * temporizador antes de ele disparar. O destaque não expirava mais e o som
 * virava um bipe por segundo, indefinidamente.
 */
function useSaleHighlight(saleAt: number | undefined, play: (() => void) | undefined): boolean {
  const [expiredSaleAt, setExpiredSaleAt] = useState<number | undefined>(undefined);

  const playRef = useRef(play);
  useEffect(() => {
    playRef.current = play;
  }, [play]);

  useEffect(() => {
    if (!saleAt) return;

    playRef.current?.();

    // O `setState` acontece no temporizador, não durante o efeito: assim não há
    // render em cascata a cada venda. Uma venda seguinte muda `saleAt` e o
    // destaque reacende sozinho, sem precisar limpar estado antes.
    const id = setTimeout(() => setExpiredSaleAt(saleAt), HIGHLIGHT_MS);
    return () => clearTimeout(id);
  }, [saleAt]);

  return saleAt !== undefined && expiredSaleAt !== saleAt;
}
