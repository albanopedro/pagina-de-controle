"use client";

import { ShoppingCart, TrendingUp } from "lucide-react";
import { useState } from "react";
import { TrendChart, type TrendPoint } from "@/components/charts/trend-chart";
import { DeltaBadge } from "@/components/design-system/delta-badge";
import { GoalProgress } from "@/components/design-system/goal-progress";
import { LiveIndicator, type ConnectionState } from "@/components/design-system/live-indicator";
import { RankingList } from "@/components/design-system/ranking-list";
import { Stat } from "@/components/design-system/stat";
import {
  EmptyState,
  ErrorState,
  LoadingState,
  OfflineBanner,
} from "@/components/design-system/states";
import { ThemeToggle } from "@/components/theme/theme-toggle";
import { Button } from "@/components/ui/button";
import { formatMoney, formatInteger } from "@/lib/format";

const TREND: TrendPoint[] = Array.from({ length: 24 }, (_, hour) => {
  const shape = Math.max(0, Math.sin((hour - 6) / 3.2)) * 12_000 + (hour > 8 ? 2_000 : 0);
  return {
    hour: String(hour).padStart(2, "0"),
    hoje: hour <= 14 ? Math.round(shape) * 100 : 0,
    ontem: Math.round(shape * 0.72 + 900) * 100,
  };
});

const RANKING = [
  {
    id: "1",
    title: "Trava Azul Engate Rápido 1/2",
    value: formatMoney(7_200),
    meta: "20 un. em estoque",
  },
  {
    id: "2",
    title: "Suporte Maquininha Pos Card",
    value: formatMoney(3_500),
    meta: "35 un. em estoque",
  },
  {
    id: "3",
    title: "Kit Presilha Trava Mangueira",
    value: formatMoney(3_400),
    meta: "539 un. em estoque",
  },
  {
    id: "4",
    title: "10 Tampas Da Escova Carvão",
    value: formatMoney(2_500),
    meta: "14 un. em estoque",
  },
  {
    id: "5",
    title: "Trava Azul Engate Rápido 3/4",
    value: formatMoney(2_400),
    meta: "22 un. em estoque",
  },
];

function Section({
  title,
  note,
  children,
}: {
  title: string;
  note?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-4">
      <div>
        <h2 className="text-xl font-semibold tracking-tight">{title}</h2>
        {note && <p className="text-content-secondary text-sm">{note}</p>}
      </div>
      {children}
    </section>
  );
}

export function Gallery() {
  const [connection, setConnection] = useState<ConnectionState>("online");

  return (
    <div className="mx-auto max-w-6xl space-y-14 px-6 py-12">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-brand text-xs font-semibold tracking-[0.2em] uppercase">Fase 3.4</p>
          <h1 className="text-4xl font-bold tracking-tight">Design System</h1>
          <p className="text-content-secondary mt-1">
            Todo componente em claro, escuro e nas duas densidades.
          </p>
        </div>
        <ThemeToggle />
      </header>

      <Section title="Cores" note="Nenhum componente escreve cor literal — tudo sai destes tokens.">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
          {[
            ["surface-0", "bg-surface-0"],
            ["surface-1", "bg-surface-1"],
            ["surface-2", "bg-surface-2"],
            ["brand", "bg-brand"],
            ["brand-strong", "bg-brand-strong"],
            ["brand-muted", "bg-brand-muted"],
            ["positive", "bg-positive"],
            ["negative", "bg-negative"],
            ["warning", "bg-warning"],
            ["info", "bg-info"],
            ["chart-2", "bg-chart-2"],
            ["chart-3", "bg-chart-3"],
          ].map(([name, className]) => (
            <div key={name} className="space-y-1.5">
              <div className={`border-border-subtle h-14 rounded-lg border ${className}`} />
              <p className="text-content-secondary font-mono text-xs">{name}</p>
            </div>
          ))}
        </div>
      </Section>

      <Section
        title="Métricas"
        note="A mesma métrica em densidade desktop e TV. Números tabulares para não tremerem ao atualizar."
      >
        <div className="grid gap-4 md:grid-cols-2">
          <Panel>
            <PanelTitle className="text-content-secondary text-sm font-medium">Desktop</PanelTitle>
            <div className="grid grid-cols-2 gap-6">
              <Stat
                label="Faturamento hoje"
                value={formatMoney(32_709)}
                tone="brand"
                icon={<TrendingUp className="text-brand size-4" aria-hidden />}
                hint={<DeltaBadge direction="up" changePercent={75.5} label="vs ontem" />}
              />
              <Stat
                label="Pedidos"
                value={formatInteger(5)}
                size="sm"
                icon={<ShoppingCart className="text-content-secondary size-4" aria-hidden />}
                hint="7 unidades"
              />
            </div>
          </Panel>

          <Panel className="dark bg-surface-0">
            <PanelTitle className="text-content-secondary text-sm font-medium">TV</PanelTitle>
            <div>
              <Stat
                label="Faturamento hoje"
                value={formatMoney(32_709)}
                density="tv"
                tone="brand"
                hint={<DeltaBadge direction="up" changePercent={75.5} label="vs ontem" />}
              />
            </div>
          </Panel>
        </div>
      </Section>

      <Section title="Variação" note="Seta e sinal, nunca só a cor.">
        <div className="flex flex-wrap items-center gap-3">
          <DeltaBadge direction="up" changePercent={75.5} label="vs ontem" />
          <DeltaBadge direction="down" changePercent={-23.4} label="vs semana passada" />
          <DeltaBadge direction="flat" changePercent={0} />
          <DeltaBadge direction="up" changePercent={undefined} label="primeiro dia" />
        </div>
      </Section>

      <Section title="Meta" note="A barra satura em 100%; o número não.">
        <div className="grid gap-6 md:grid-cols-2">
          <Panel>
            <div className="pt-6">
              <GoalProgress achievedCents={32_709} targetCents={150_000} percentage={21.8} />
            </div>
          </Panel>
          <Panel>
            <div className="pt-6">
              <GoalProgress achievedCents={186_000} targetCents={150_000} percentage={124} />
            </div>
          </Panel>
        </div>
      </Section>

      <Section title="Gráficos" note="Hoje em área sólida, ontem em traço apagado.">
        <Panel>
          <PanelTitle>Vendas por hora</PanelTitle>
          <TrendChart data={TREND} />
        </Panel>
      </Section>

      <Section title="Ranking">
        <div className="grid gap-4 md:grid-cols-2">
          <Panel>
            <PanelTitle>Mais vendidos</PanelTitle>
            <div>
              <RankingList items={RANKING} />
            </div>
          </Panel>
          <Panel className="dark bg-surface-0">
            <PanelTitle className="text-content-primary">Mais vendidos · TV</PanelTitle>
            <div>
              <RankingList items={RANKING.slice(0, 3)} density="tv" />
            </div>
          </Panel>
        </div>
      </Section>

      <Section
        title="Estados"
        note="Todo widget de dados cobre os cinco. Sem isso, só o caminho feliz é implementado."
      >
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          <Panel>
            <div className="pt-6">
              <LoadingState />
            </div>
          </Panel>
          <Panel>
            <div className="pt-6">
              <EmptyState
                title="Nenhuma venda ainda"
                description="Os números aparecem na primeira venda."
                action={
                  <Button size="sm" variant="outline">
                    Conectar marketplace
                  </Button>
                }
              />
            </div>
          </Panel>
          <Panel>
            <div className="pt-6">
              <ErrorState description="A API não respondeu." onRetry={() => undefined} />
            </div>
          </Panel>
          <Panel className="overflow-hidden">
            <OfflineBanner lastUpdatedAt="13:34" />
            <div className="pt-6">
              <Stat label="Faturamento hoje" value={formatMoney(32_709)} size="sm" />
            </div>
          </Panel>
        </div>
      </Section>

      <Section
        title="Conexão"
        note="Numa TV sem ninguém por perto, é o que prova que a tela não travou."
      >
        <div className="flex flex-wrap items-center gap-6">
          {(["online", "reconnecting", "offline"] as const).map((state) => (
            <button key={state} type="button" onClick={() => setConnection(state)}>
              <LiveIndicator state={state} />
            </button>
          ))}
          <div className="border-border-subtle rounded-lg border px-4 py-2">
            <LiveIndicator state={connection} density="tv" />
          </div>
        </div>
      </Section>

      <Section title="Controles">
        <div className="flex flex-wrap items-center gap-3">
          <Button>Conectar marketplace</Button>
          <Button variant="secondary">Secundário</Button>
          <Button variant="outline">Contorno</Button>
          <Button variant="ghost">Fantasma</Button>
          <Button variant="destructive">Revogar</Button>
          <Button disabled>Desabilitado</Button>
        </div>
      </Section>
    </div>
  );
}

/**
 * Andaime da vitrine.
 *
 * Divs com os tokens do produto, e não um primitivo do shadcn: `Card` existia
 * só para esta página, e um componente vivo apenas na própria vitrine é
 * inventário, não design system.
 */
function Panel({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <div
      className={`border-border-subtle bg-surface-1 rounded-xl border p-6 ${className ?? ""}`.trim()}
    >
      {children}
    </div>
  );
}

function PanelTitle({ className, children }: { className?: string; children: React.ReactNode }) {
  return <p className={`mb-4 font-medium ${className ?? ""}`.trim()}>{children}</p>;
}
