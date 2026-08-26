import type { LiveMetrics } from "@sld/contracts/realtime";
import type { MarketplaceId } from "@sld/domain";

export type DaySummary = {
  date: string;
  revenueCents: number;
  orders: number;
  units: number;
};

/**
 * Agregados diários materializados.
 *
 * Existem porque o Redis retém oito dias: comparar com o mês anterior varrendo
 * a tabela de pedidos custaria uma leitura pesada a cada 30 segundos, em toda
 * TV aberta. O snapshot é escrito uma vez por dia e lido milhares.
 */
export interface SnapshotRepository {
  /** Recalcula e grava o dia inteiro a partir dos pedidos. Idempotente. */
  rebuild(companyId: string, date: string, timeZone: string): Promise<LiveMetrics>;

  /** Resumo de dias específicos. Dias sem snapshot simplesmente não vêm. */
  summarize(companyId: string, dates: readonly string[]): Promise<Map<string, DaySummary>>;

  /**
   * Faturamento acumulado de um mês (`YYYY-MM`), para a meta mensal.
   *
   * `excludeDate` existe porque o dia corrente também tem snapshot: a
   * reconciliação horária o grava de propósito, para o dia não ficar sem
   * histórico se o processo cair antes das 3h. Quem combina este total com o
   * faturamento ao vivo precisa excluí-lo, ou conta o dia duas vezes.
   */
  monthTotal(companyId: string, month: string, excludeDate?: string): Promise<number>;

  /**
   * Faturamento acumulado num intervalo fechado de dias (`YYYY-MM-DD`).
   *
   * Base da meta semanal e da de 90 dias, que não caem em fronteira de mês.
   * `excludeDate` tem o mesmo papel de `monthTotal`: tirar o dia corrente para
   * quem vai somá-lo ao vivo.
   */
  rangeTotal(companyId: string, from: string, to: string, excludeDate?: string): Promise<number>;

  /** Empresas com alguma conexão ativa — as que o job noturno precisa processar. */
  companiesToSnapshot(): Promise<{ companyId: string; timeZone: string }[]>;

  /** Snapshot já materializado de um dia, se existir. */
  find(
    companyId: string,
    date: string,
    marketplaceId?: MarketplaceId,
  ): Promise<LiveMetrics | undefined>;
}
