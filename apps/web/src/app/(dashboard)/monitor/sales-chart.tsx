"use client";

import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatMoney, formatMoneyCompact } from "@/lib/format";

export type SalesPoint = {
  /** `21/07` — já formatado: o eixo não deve refazer conta de fuso. */
  dia: string;
  "Mercado Livre": number;
  Shopee: number;
  Total: number;
};

/**
 * Evolução das vendas, três séries.
 *
 * Linha, e não área como no gráfico por hora: aqui o que se lê é a comparação
 * entre canais dia a dia, e área sobreposta esconderia a série de baixo. O
 * total vai em branco por cima porque é a referência — as outras duas explicam
 * a forma dele.
 */
export function SalesChart({ data }: { data: SalesPoint[] }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border-subtle)" vertical={false} />

        <XAxis
          dataKey="dia"
          tickLine={false}
          axisLine={false}
          tick={{ fill: "var(--color-content-tertiary)", fontSize: 11 }}
        />
        <YAxis
          tickLine={false}
          axisLine={false}
          width={62}
          tick={{ fill: "var(--color-content-tertiary)", fontSize: 11 }}
          tickFormatter={(value: number) => formatMoneyCompact(value)}
        />

        <Tooltip
          cursor={{ stroke: "var(--color-border-subtle)" }}
          contentStyle={{
            background: "var(--color-surface-1)",
            border: "1px solid var(--color-border-subtle)",
            borderRadius: "var(--radius-md)",
            color: "var(--color-content-primary)",
            fontSize: 12,
          }}
          formatter={(value, name) => [formatMoney(Number(value ?? 0)), String(name)]}
        />
        <Legend
          verticalAlign="top"
          height={28}
          iconType="circle"
          wrapperStyle={{ fontSize: 12, color: "var(--color-content-secondary)" }}
        />

        <Line
          type="monotone"
          dataKey="Mercado Livre"
          stroke="var(--color-chart-2)"
          strokeWidth={2}
          dot={{ r: 3 }}
        />
        <Line
          type="monotone"
          dataKey="Shopee"
          stroke="var(--color-chart-1)"
          strokeWidth={2}
          dot={{ r: 3 }}
        />
        <Line
          type="monotone"
          dataKey="Total"
          stroke="var(--color-content-primary)"
          strokeWidth={2.5}
          dot={{ r: 3.5 }}
        />
      </LineChart>
    </ResponsiveContainer>
  );
}
