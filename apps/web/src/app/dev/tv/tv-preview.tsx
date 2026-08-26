"use client";

import { useEffect, useState } from "react";
import { TrendChart, type TrendPoint } from "@/components/charts/trend-chart";
import { DeltaBadge } from "@/components/design-system/delta-badge";
import { GoalProgress } from "@/components/design-system/goal-progress";
import { RankingList } from "@/components/design-system/ranking-list";
import { Stat } from "@/components/design-system/stat";
import { TvShell } from "@/components/layout/tv-shell";
import { formatInteger, formatMoney, formatTime } from "@/lib/format";

const TREND: TrendPoint[] = Array.from({ length: 24 }, (_, hour) => {
  // Curva realista: começa às 8h, pico à tarde, cai à noite.
  const shape = Math.max(0, Math.sin(((hour - 8) / 14) * Math.PI)) * 12_000;
  return {
    hour: String(hour).padStart(2, "0"),
    hoje: hour <= 18 ? Math.round(shape) * 100 : 0,
    ontem: Math.round(shape * 0.72 + 900) * 100,
  };
});

const RANKING = [
  { id: "1", title: "Trava Azul Engate Rápido 1/2", value: formatMoney(7_200), meta: "20 un." },
  { id: "2", title: "Suporte Maquininha Pos Card", value: formatMoney(3_500), meta: "35 un." },
  { id: "3", title: "Kit Presilha Trava Mangueira", value: formatMoney(3_400), meta: "539 un." },
];

export function TvPreview() {
  const [clock, setClock] = useState("--:--");

  // Renderizado só no cliente: a hora do servidor divergiria na hidratação.
  useEffect(() => {
    const tick = () => setClock(formatTime(new Date()));
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, []);

  return (
    <TvShell companyName="Empresa Demo" clock={clock} connection="online">
      <div className="grid h-full min-h-0 grid-cols-3 grid-rows-2 gap-6">
        <section className="border-border-subtle bg-surface-1 col-span-1 row-span-1 flex min-h-0 flex-col justify-center gap-8 rounded-2xl border p-8">
          <Stat
            label="Faturamento hoje"
            value={formatMoney(32_709)}
            density="tv"
            tone="brand"
            hint={<DeltaBadge direction="up" changePercent={75.5} label="vs ontem" />}
          />
          <div className="grid grid-cols-2 gap-6">
            <Stat label="Pedidos" value={formatInteger(5)} density="tv" size="sm" />
            <Stat label="Ticket médio" value={formatMoney(2_600)} density="tv" size="sm" />
          </div>
        </section>

        <section className="border-border-subtle bg-surface-1 col-span-2 row-span-1 flex min-h-0 flex-col rounded-2xl border p-8">
          <h2 className="text-content-secondary mb-4 text-xl font-medium tracking-[0.14em] uppercase">
            Vendas por hora
          </h2>
          <div className="min-h-0 flex-1">
            <TrendChart data={TREND} density="tv" height={260} />
          </div>
        </section>

        <section className="border-border-subtle bg-surface-1 col-span-2 row-span-1 flex min-h-0 flex-col overflow-hidden rounded-2xl border p-8">
          <h2 className="text-content-secondary mb-4 text-xl font-medium tracking-[0.14em] uppercase">
            Meta do dia
          </h2>
          <div className="shrink-0">
            <GoalProgress
              achievedCents={32_709}
              targetCents={150_000}
              percentage={21.8}
              density="tv"
            />
          </div>
          <div className="border-border-subtle mt-6 min-h-0 overflow-hidden border-t pt-6">
            <RankingList items={RANKING} density="tv" limit={2} />
          </div>
        </section>

        <section className="border-border-subtle bg-surface-1 col-span-1 row-span-1 flex min-h-0 flex-col items-center justify-center gap-4 rounded-2xl border p-8">
          <h2 className="text-content-secondary text-xl font-medium tracking-[0.14em] uppercase">
            Comparativo
          </h2>
          <DeltaBadge direction="up" changePercent={75.5} label="vs ontem" />
        </section>
      </div>
    </TvShell>
  );
}
