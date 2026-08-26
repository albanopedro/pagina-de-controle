import { Inject, Injectable } from "@nestjs/common";
import { dayKey, statusCountsAsRevenue, startOfDay, type OrderStatus } from "@sld/domain";
import { runWithoutTenant, toCents, type Database } from "@sld/infrastructure";
import { DATABASE } from "../database/database.module";

const DAY_MS = 24 * 60 * 60 * 1000;

export type SalesDay = {
  /** `YYYY-MM-DD` no fuso da empresa. */
  date: string;
  totalCents: number;
  /** Faturamento do dia por canal. Chave é o `MarketplaceId`. */
  byMarketplaceCents: Record<string, number>;
};

export type SalesHistory = {
  days: SalesDay[];
  averageCents: number;
  best: { date: string; cents: number } | null;
  worst: { date: string; cents: number } | null;
};

/**
 * Evolução das vendas nos últimos dias, por canal.
 *
 * Lê `Order` direto em vez de `MetricSnapshot` por dois motivos. O primeiro é
 * cobertura: o snapshot só existe para os dias em que o job rodou, e uma
 * instalação recém-ligada teria buracos no gráfico. O segundo é recorte — o
 * snapshot consolidado guarda `marketplaceId: null`, então dele não sai a série
 * por canal que o painel desenha.
 *
 * O custo é aceitável porque a janela é fixa e curta: sete dias de pedidos, uma
 * consulta, numa página que recarrega por navegação e não a cada venda.
 */
@Injectable()
export class SalesHistoryReader {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async lastDays(companyId: string, timeZone: string, days: number): Promise<SalesHistory> {
    const now = new Date();
    // O começo do dia mais antigo da janela, no fuso da empresa: cortar por UTC
    // incluiria ou perderia algumas horas na ponta.
    const from = startOfDay(new Date(now.getTime() - (days - 1) * DAY_MS), timeZone);

    const orders = await runWithoutTenant(async () =>
      this.db.order.findMany({
        where: { companyId, placedAt: { gte: from } },
        select: { status: true, grossAmount: true, placedAt: true, marketplaceId: true },
      }),
    );

    // Todos os dias da janela nascem zerados: um dia sem venda é informação, e
    // omiti-lo faria o gráfico ligar dois pontos não adjacentes como se o
    // período fosse contínuo.
    const buckets = new Map<string, SalesDay>();
    for (let index = days - 1; index >= 0; index -= 1) {
      const date = dayKey(new Date(now.getTime() - index * DAY_MS), timeZone);
      buckets.set(date, { date, totalCents: 0, byMarketplaceCents: {} });
    }

    for (const order of orders) {
      if (!statusCountsAsRevenue(order.status as OrderStatus)) continue;

      const bucket = buckets.get(dayKey(order.placedAt, timeZone));
      // Fora da janela: a consulta corta por instante, e o dia local da ponta
      // pode cair antes do primeiro balde.
      if (!bucket) continue;

      const cents = toCents(order.grossAmount);
      bucket.totalCents += cents;
      bucket.byMarketplaceCents[order.marketplaceId] =
        (bucket.byMarketplaceCents[order.marketplaceId] ?? 0) + cents;
    }

    return summarize([...buckets.values()]);
  }
}

/**
 * Média, melhor e pior dia.
 *
 * A média divide pela janela inteira, incluindo dias zerados: é a pergunta que
 * o painel faz — "quanto rendeu por dia" —, e ignorar os dias parados
 * responderia outra, mais bonita e menos útil.
 *
 * Melhor e pior só existem com alguma venda na janela. Numa instalação recém
 * ligada, "pior dia: R$ 0,00" seria ruído apresentado como diagnóstico.
 */
function summarize(days: SalesDay[]): SalesHistory {
  const total = days.reduce((sum, day) => sum + day.totalCents, 0);
  const comVenda = days.filter((day) => day.totalCents > 0);

  const ordenados = [...comVenda].sort((a, b) => a.totalCents - b.totalCents);
  const menor = ordenados[0];
  const maior = ordenados[ordenados.length - 1];

  return {
    days,
    averageCents: days.length > 0 ? Math.round(total / days.length) : 0,
    best: maior ? { date: maior.date, cents: maior.totalCents } : null,
    worst: menor ? { date: menor.date, cents: menor.totalCents } : null,
  };
}
