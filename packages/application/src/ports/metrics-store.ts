import type { MetricsDelta } from "@sld/domain";
import type { LiveMetrics, OrderSummary } from "@sld/contracts/realtime";

export type MetricsKey = {
  companyId: string;
  /** Dia no fuso da empresa, `YYYY-MM-DD`. */
  date: string;
};

/**
 * Métricas quentes do dia.
 *
 * Existe porque `SUM()` sobre a tabela de pedidos a cada venda não escala com N
 * empresas × M TVs abertas. Aqui a leitura é O(1) e independe do volume histórico.
 *
 * O Postgres continua sendo a fonte da verdade: este armazenamento pode ser
 * perdido e reconstruído a partir dos pedidos do dia.
 */
export interface MetricsStore {
  /**
   * Aplica o efeito de uma venda e devolve o estado já atualizado.
   *
   * `order` alimenta a lista de últimas vendas. Fica aqui, e não só no cliente,
   * porque uma TV que reinicia precisa reencontrar a lista cheia.
   */
  apply(key: MetricsKey, delta: MetricsDelta, order?: OrderSummary): Promise<LiveMetrics>;
  read(key: MetricsKey): Promise<LiveMetrics>;

  /**
   * Reescreve o dia inteiro a partir da verdade do Postgres.
   *
   * Só para o cache **perdido**, não para corrigir divergência pequena: a
   * reconciliação horária chama isto quando o cache está zerado e o banco tem
   * venda. Sem este caminho, perder o Redis no meio do dia — reinício da
   * máquina, `flushdb`, despejo por memória — deixava a TV em R$ 0,00 até o
   * fechamento das 3h, com as vendas entrando normalmente no banco e ninguém
   * sabendo que o número na tela estava errado.
   *
   * Substitui em vez de somar. É seguro justamente porque o gatilho é o cache
   * vazio: não há contador concorrente a preservar.
   */
  restore(key: MetricsKey, metrics: LiveMetrics): Promise<void>;
}
