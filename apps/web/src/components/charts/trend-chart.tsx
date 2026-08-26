"use client";

import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatMoney, formatMoneyCompact } from "@/lib/format";

/**
 * Ponto do gráfico.
 *
 * Valores em **centavos**, como em todo o resto do sistema. Receber reais aqui
 * e centavos no resto foi exatamente o que produziu um eixo dividido por cem.
 */
export type TrendPoint = { hour: string; hoje: number; ontem?: number };

/**
 * Vendas por hora, hoje contra ontem.
 *
 * Área em vez de linha porque a leitura a distância é de volume, não de valor
 * pontual. O dia anterior fica em traço apagado: é referência, não protagonista.
 */
export function TrendChart({
  data,
  density = "desktop",
  height,
  currency,
}: {
  data: TrendPoint[];
  density?: "desktop" | "tv";
  /** Altura fixa em px, ou `"fill"` para ocupar o container. Na TV o espaço é
   *  o que sobra do grid, então altura fixa acaba cortando o eixo. */
  height?: number | "fill";
  /** Moeda da empresa, para o eixo e o tooltip. */
  currency?: string;
}) {
  const tv = density === "tv";
  const fontSize = tv ? 18 : 12;
  // Numa TV o gráfico se redesenha a cada venda, o dia inteiro. Reanimar a área
  // toda vez vira ruído em cima do dado e gasta CPU sem parar.
  const animate = !tv;

  return (
    <ResponsiveContainer
      width="100%"
      height={height === "fill" ? "100%" : (height ?? (tv ? 320 : 220))}
    >
      <AreaChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
        <defs>
          <linearGradient id="fill-hoje" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--color-chart-1)" stopOpacity={0.45} />
            <stop offset="100%" stopColor="var(--color-chart-1)" stopOpacity={0} />
          </linearGradient>
        </defs>

        <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border-subtle)" vertical={false} />

        <XAxis
          dataKey="hour"
          tickLine={false}
          axisLine={false}
          tick={{ fill: "var(--color-content-tertiary)", fontSize }}
          interval={tv ? 1 : "preserveStartEnd"}
        />
        <YAxis
          tickLine={false}
          axisLine={false}
          width={tv ? 90 : 64}
          tick={{ fill: "var(--color-content-tertiary)", fontSize }}
          tickFormatter={(value: number) => formatMoneyCompact(value, currency)}
        />

        <Tooltip
          cursor={{ stroke: "var(--color-border-subtle)" }}
          contentStyle={{
            background: "var(--color-surface-1)",
            border: "1px solid var(--color-border-subtle)",
            borderRadius: "var(--radius-md)",
            color: "var(--color-content-primary)",
            fontSize,
          }}
          formatter={(value, name) => [formatMoney(Number(value ?? 0), currency), String(name)]}
        />

        {data.some((point) => point.ontem !== undefined) && (
          <Area
            type="monotone"
            dataKey="ontem"
            name="Ontem"
            stroke="var(--color-chart-5)"
            strokeDasharray="4 4"
            strokeWidth={tv ? 2 : 1.5}
            fill="none"
            dot={false}
            isAnimationActive={animate}
          />
        )}

        <Area
          type="monotone"
          dataKey="hoje"
          name="Hoje"
          stroke="var(--color-chart-1)"
          strokeWidth={tv ? 4 : 2.5}
          fill="url(#fill-hoje)"
          dot={false}
          activeDot={{ r: tv ? 7 : 4 }}
          isAnimationActive={animate}
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}
