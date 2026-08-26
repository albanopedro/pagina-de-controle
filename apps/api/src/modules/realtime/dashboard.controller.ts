import { Controller, Get, Inject } from "@nestjs/common";
import type { CurrentCompany } from "@sld/infrastructure";
import { CURRENT_COMPANY } from "../tenant/tenant.tokens";
import { MetricsReader, type DashboardState } from "./metrics.reader";
import { SalesHistoryReader, type SalesHistory } from "./sales-history.reader";

/** Janela do gráfico de evolução do painel. */
const HISTORY_DAYS = 7;

export type MonitorState = DashboardState & { history: SalesHistory };

/**
 * Estado da dashboard por HTTP.
 *
 * O gateway de socket já resolve isto no handshake — esta rota existe para o
 * painel desktop, que renderiza como Server Component e não abre socket. Uma
 * leitura por navegação é suficiente ali; quem precisa do número mudando sem
 * recarregar é a TV, que usa o caminho de tempo real.
 */
@Controller("dashboard")
export class DashboardController {
  constructor(
    private readonly metrics: MetricsReader,
    private readonly history: SalesHistoryReader,
    @Inject(CURRENT_COMPANY) private readonly company: CurrentCompany,
  ) {}

  @Get()
  async read(): Promise<DashboardState> {
    return this.metrics.readDashboard(await this.company.id());
  }

  /**
   * O mesmo estado, mais a evolução dos últimos dias.
   *
   * Rota separada porque a série custa uma varredura de sete dias de pedidos, e
   * a TV — que pede o estado a cada 30 segundos — não desenha esse gráfico. Só
   * o painel geral paga esse custo, uma vez por navegação.
   */
  @Get("monitor")
  async monitor(): Promise<MonitorState> {
    const { id, timezone } = await this.company.resolve();

    const [state, history] = await Promise.all([
      this.metrics.readDashboard(id),
      this.history.lastDays(id, timezone, HISTORY_DAYS),
    ]);

    return { ...state, history };
  }
}
