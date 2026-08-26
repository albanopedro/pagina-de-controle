import type { MarketplaceId } from "@sld/domain";

export type Goal = {
  targetCents: number;
};

/** Mantido pelo nome antigo enquanto houver consumidor. */
export type DailyGoal = Goal;

/**
 * Horizonte de acompanhamento.
 *
 * Quatro porque cada um responde uma pergunta diferente: se hoje rendeu, se a
 * semana está no ritmo, se o mês fecha, e se o trimestre chega onde precisa.
 * Um número só — o do dia — não distingue um dia ruim de uma tendência ruim.
 */
export type GoalHorizon = "DAILY" | "WEEKLY" | "MONTHLY" | "QUARTERLY";

/**
 * A meta vigente, na forma que uma tela de edição precisa: `id` para permitir
 * trocar o valor, `period` para mostrar desde quando ele vale — não
 * necessariamente hoje, já que uma meta continua ativa até ser substituída.
 */
export type ActiveGoal = Goal & {
  id: string;
  type: GoalHorizon;
  /** Início do período em que esta meta foi definida, `YYYY-MM-DD`. */
  period: string;
};

export interface GoalRepository {
  /**
   * Meta ativa de um horizonte. `period` é sempre o **primeiro dia** dele: o
   * próprio dia, a segunda-feira da semana, o dia 1º do mês, ou o início da
   * janela de 90 dias.
   */
  findActive(companyId: string, horizon: GoalHorizon, period: string): Promise<Goal | undefined>;

  /**
   * Meta do dia de um canal específico.
   *
   * Separada da meta da empresa porque somar as duas não faria sentido: a do
   * Mercado Livre e a da Shopee particionam a mesma expectativa, e o total tem
   * meta própria.
   */
  findActiveForMarketplace(
    companyId: string,
    marketplaceId: MarketplaceId,
    date: string,
  ): Promise<Goal | undefined>;

  /**
   * Igual a `findActive`, com o suficiente a mais para uma tela editar.
   *
   * Existe para a tela de Metas não reimplementar a consulta por conta própria
   * — foi exatamente isso que a deixou desalinhada quando `findActive` passou
   * de data exata para "mais recente até a data": a tela continuou em data
   * exata, sozinha, e passou a mostrar "meta não definida" para um alvo que o
   * Monitor e a TV, lendo daqui, mostravam corretamente.
   */
  findActiveDetailed(
    companyId: string,
    horizon: GoalHorizon,
    date: string,
  ): Promise<ActiveGoal | undefined>;
}
