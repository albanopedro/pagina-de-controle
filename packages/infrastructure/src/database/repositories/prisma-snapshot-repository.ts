import type { DaySummary, SnapshotRepository } from "@sld/application";
import { emptyMetrics, type LiveMetrics } from "@sld/contracts/realtime";
import {
  calculateAverageTimeBetweenSales,
  hourOfDay,
  startOfDay,
  startOfNextDay,
  statusCountsAsRevenue,
  type OrderStatus,
} from "@sld/domain";
import type { Database } from "../prisma-client";
import { toCents, toDecimal } from "../decimal";
import { runWithoutTenant } from "../tenant/tenant-context";

const TOP = 10;

/**
 * Snapshots diários sobre Prisma.
 *
 * A reconstrução lê os pedidos do dia e recalcula tudo do zero, em vez de somar
 * incrementos. É mais caro, mas roda uma vez por dia e é o que torna o snapshot
 * **a correção** do Redis: se um evento se perdeu no meio do dia, o número
 * histórico sai certo mesmo assim.
 */
export class PrismaSnapshotRepository implements SnapshotRepository {
  constructor(private readonly db: Database) {}

  async rebuild(companyId: string, date: string, timeZone: string): Promise<LiveMetrics> {
    const reference = new Date(`${date}T12:00:00.000Z`);
    const from = startOfDay(reference, timeZone);
    const to = startOfNextDay(reference, timeZone);

    const orders = await runWithoutTenant(async () =>
      this.db.order.findMany({
        where: { companyId, placedAt: { gte: from, lt: to } },
        select: {
          status: true,
          grossAmount: true,
          placedAt: true,
          marketplaceId: true,
          customerId: true,
          items: { select: { title: true, category: true, quantity: true, totalPrice: true } },
        },
      }),
    );

    const metrics = this.aggregate(orders, date, timeZone);
    await this.persist(companyId, date, metrics);

    return metrics;
  }

  private aggregate(
    orders: {
      status: string;
      grossAmount: unknown;
      placedAt: Date;
      marketplaceId: string;
      customerId: string | null;
      items: { title: string; category: string | null; quantity: number; totalPrice: unknown }[];
    }[],
    date: string,
    timeZone: string,
  ): LiveMetrics {
    const metrics = emptyMetrics(date);
    const buyers = new Set<string>();
    const products = new Map<string, { units: number; revenueCents: number }>();
    const categories = new Map<string, { units: number; revenueCents: number }>();
    const saleInstants: Date[] = [];

    for (const order of orders) {
      // A regra vem do domínio, não de uma lista repetida aqui. A cópia anterior
      // esquecia `PENDING` — que é o estado inicial normal do Mercado Livre
      // (`confirmed`, `payment_in_process`) — e inflava o histórico, quebrava os
      // comparativos e fazia a reconciliação horária acusar divergência
      // permanente contra o Redis, que sempre aplicou a regra certa.
      if (!statusCountsAsRevenue(order.status as OrderStatus)) continue;

      const cents = toCents(order.grossAmount);

      metrics.revenueCents += cents;
      metrics.orders += 1;
      const hour = hourOfDay(order.placedAt, timeZone);
      metrics.hourlyRevenueCents[hour] = (metrics.hourlyRevenueCents[hour] ?? 0) + cents;
      metrics.revenueByMarketplaceCents[order.marketplaceId] =
        (metrics.revenueByMarketplaceCents[order.marketplaceId] ?? 0) + cents;

      // O mesmo recorte que o Redis mantém ao vivo. Preencher só a receita aqui
      // faria o histórico e o dia corrente responderem coisas diferentes para o
      // mesmo campo do mesmo contrato.
      const channel = (metrics.byMarketplace[order.marketplaceId] ??= {
        revenueCents: 0,
        orders: 0,
        units: 0,
        avgTicketCents: 0,
      });
      channel.revenueCents += cents;
      channel.orders += 1;

      if (order.customerId) buyers.add(order.customerId);
      saleInstants.push(order.placedAt);

      for (const item of order.items) {
        metrics.units += item.quantity;
        channel.units += item.quantity;
        bump(products, item.title, item.quantity, toCents(item.totalPrice));
        if (item.category) bump(categories, item.category, item.quantity, toCents(item.totalPrice));
      }
    }

    metrics.uniqueBuyers = buyers.size;
    metrics.avgTicketCents =
      metrics.orders > 0 ? Math.round(metrics.revenueCents / metrics.orders) : 0;

    for (const channel of Object.values(metrics.byMarketplace)) {
      channel.avgTicketCents =
        channel.orders > 0 ? Math.round(channel.revenueCents / channel.orders) : 0;
    }

    metrics.topProducts = rank(products).map(([key, value]) => ({
      key,
      title: key,
      units: value.units,
      revenueCents: value.revenueCents,
    }));

    metrics.topCategories = rank(categories).map(([name, value]) => ({
      name,
      units: value.units,
      revenueCents: value.revenueCents,
    }));

    const average = calculateAverageTimeBetweenSales(saleInstants);
    metrics.avgTimeBetweenSalesMs = average === undefined ? null : Math.round(average);

    return metrics;
  }

  private async persist(companyId: string, date: string, metrics: LiveMetrics): Promise<void> {
    const period = new Date(`${date}T00:00:00.000Z`);

    const data = {
      revenue: toDecimal(metrics.revenueCents),
      orders: metrics.orders,
      units: metrics.units,
      avgTicket: toDecimal(metrics.avgTicketCents),
      uniqueBuyers: metrics.uniqueBuyers,
      hourlyRevenue: metrics.hourlyRevenueCents,
      topProducts: metrics.topProducts,
      topCategories: metrics.topCategories,
      avgTimeBetweenSalesMs: metrics.avgTimeBetweenSalesMs,
    };

    await runWithoutTenant(async () => {
      // `marketplaceId: null` é o consolidado. O recorte por canal entra quando
      // houver mais de um conectado com volume que justifique.
      const existing = await this.db.metricSnapshot.findFirst({
        where: { companyId, date: period, marketplaceId: null },
        select: { id: true },
      });

      if (existing) {
        await this.db.metricSnapshot.update({ where: { id: existing.id }, data });
        return;
      }

      await this.db.metricSnapshot.create({ data: { companyId, date: period, ...data } });
    });
  }

  async summarize(companyId: string, dates: readonly string[]): Promise<Map<string, DaySummary>> {
    const periods = dates.map((date) => new Date(`${date}T00:00:00.000Z`));

    const rows = await runWithoutTenant(async () =>
      this.db.metricSnapshot.findMany({
        where: { companyId, marketplaceId: null, date: { in: periods } },
        select: { date: true, revenue: true, orders: true, units: true },
      }),
    );

    return new Map(
      rows.map((row) => {
        const date = row.date.toISOString().slice(0, 10);
        return [
          date,
          {
            date,
            revenueCents: toCents(row.revenue),
            orders: row.orders,
            units: row.units,
          },
        ];
      }),
    );
  }

  async monthTotal(companyId: string, month: string, excludeDate?: string): Promise<number> {
    const from = new Date(`${month}-01T00:00:00.000Z`);
    const to = new Date(from);
    to.setUTCMonth(to.getUTCMonth() + 1);

    const rows = await runWithoutTenant(async () =>
      this.db.metricSnapshot.findMany({
        where: {
          companyId,
          marketplaceId: null,
          date: {
            gte: from,
            lt: to,
            ...(excludeDate ? { not: new Date(`${excludeDate}T00:00:00.000Z`) } : {}),
          },
        },
        select: { revenue: true },
      }),
    );

    return rows.reduce((total, row) => total + toCents(row.revenue), 0);
  }

  async rangeTotal(
    companyId: string,
    from: string,
    to: string,
    excludeDate?: string,
  ): Promise<number> {
    const rows = await runWithoutTenant(async () =>
      this.db.metricSnapshot.findMany({
        where: {
          companyId,
          marketplaceId: null,
          date: {
            gte: new Date(`${from}T00:00:00.000Z`),
            lte: new Date(`${to}T00:00:00.000Z`),
            ...(excludeDate ? { not: new Date(`${excludeDate}T00:00:00.000Z`) } : {}),
          },
        },
        select: { revenue: true },
      }),
    );

    return rows.reduce((total, row) => total + toCents(row.revenue), 0);
  }

  async companiesToSnapshot(): Promise<{ companyId: string; timeZone: string }[]> {
    const companies = await runWithoutTenant(async () =>
      this.db.company.findMany({
        where: { connections: { some: {} } },
        select: { id: true, timezone: true },
      }),
    );

    return companies.map((company) => ({ companyId: company.id, timeZone: company.timezone }));
  }

  async find(companyId: string, date: string): Promise<LiveMetrics | undefined> {
    const row = await runWithoutTenant(async () =>
      this.db.metricSnapshot.findFirst({
        where: { companyId, marketplaceId: null, date: new Date(`${date}T00:00:00.000Z`) },
      }),
    );

    if (!row) return undefined;

    const metrics = emptyMetrics(date);
    metrics.revenueCents = toCents(row.revenue);
    metrics.orders = row.orders;
    metrics.units = row.units;
    metrics.avgTicketCents = toCents(row.avgTicket);
    metrics.uniqueBuyers = row.uniqueBuyers;
    metrics.hourlyRevenueCents = row.hourlyRevenue as number[];
    metrics.topProducts = row.topProducts as LiveMetrics["topProducts"];
    metrics.topCategories = row.topCategories as LiveMetrics["topCategories"];
    metrics.avgTimeBetweenSalesMs = row.avgTimeBetweenSalesMs;

    return metrics;
  }
}

function bump(
  target: Map<string, { units: number; revenueCents: number }>,
  key: string,
  units: number,
  revenueCents: number,
): void {
  const current = target.get(key) ?? { units: 0, revenueCents: 0 };
  current.units += units;
  current.revenueCents += revenueCents;
  target.set(key, current);
}

function rank(
  source: Map<string, { units: number; revenueCents: number }>,
): [string, { units: number; revenueCents: number }][] {
  return [...source.entries()].sort(([, a], [, b]) => b.units - a.units).slice(0, TOP);
}
