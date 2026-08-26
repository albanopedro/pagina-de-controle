import { Injectable, Logger } from "@nestjs/common";
import { Interval } from "@nestjs/schedule";
import { REALTIME_EVENT } from "@sld/contracts/realtime";
import { MetricsReader } from "./metrics.reader";
import { RealtimeGateway } from "./realtime.gateway";

const TICK_MS = 30_000;

/**
 * Reconciliação periódica das telas abertas.
 *
 * Uma TV fica ligada por semanas. Qualquer estratégia puramente incremental
 * acumula divergência — um evento perdido numa queda de rede, uma reconexão no
 * meio de uma venda — e ninguém percebe até o número estar errado há dias.
 *
 * O tick manda o estado completo a cada 30s. Não é polling do banco: lê do Redis
 * quente, e só para empresas que têm alguém olhando.
 */
@Injectable()
export class MetricsTickService {
  private readonly logger = new Logger(MetricsTickService.name);

  constructor(
    private readonly gateway: RealtimeGateway,
    private readonly metrics: MetricsReader,
  ) {}

  @Interval(TICK_MS)
  async tick(): Promise<void> {
    const companyIds = this.gateway.connectedCompanies();
    if (companyIds.length === 0) return;

    await Promise.all(
      companyIds.map(async (companyId) => {
        try {
          const state = await this.metrics.readDashboard(companyId);
          this.gateway.broadcast(companyId, REALTIME_EVENT.MetricsTick, state);
        } catch (error) {
          this.logger.warn(`tick falhou para ${companyId}: ${String(error)}`);
        }
      }),
    );
  }
}
