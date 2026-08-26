import { Inject, Injectable } from "@nestjs/common";
import type { MetricsStore } from "@sld/application";
import type { DashboardContext, LiveMetrics } from "@sld/contracts/realtime";
import { dayKey } from "@sld/domain";
import { runWithoutTenant, type Database } from "@sld/infrastructure";
import { DATABASE } from "../database/database.module";
import { METRICS_STORE } from "../ingestion/ingestion.tokens";
import { DashboardContextBuilder } from "./dashboard-context.builder";

export type DashboardState = {
  metrics: LiveMetrics;
  context: DashboardContext;
};

/**
 * O fuso muda raramente, mas muda — pela tela de Configurações.
 *
 * Um minuto é curto o bastante para a correção aparecer enquanto a pessoa ainda
 * está olhando, e longo o bastante para poupar a consulta em todo handshake de
 * socket e em todo tick de 30 s. `SettingsController` também invalida a entrada
 * na hora, então este prazo é só a rede de segurança para uma escrita que não
 * passou por lá (seed, `psql`, outra réplica).
 */
const TIME_ZONE_TTL_MS = 60_000;

/**
 * Lê o estado da dashboard de uma empresa.
 *
 * Resolve o fuso antes de tudo: "hoje" é o hoje da empresa. Uma venda às 22h em
 * São Paulo já é do dia seguinte em UTC, e a TV viraria o dia às 21h.
 */
@Injectable()
export class MetricsReader {
  private readonly timeZones = new Map<string, { value: string; expiresAt: number }>();

  constructor(
    @Inject(METRICS_STORE) private readonly metrics: MetricsStore,
    private readonly context: DashboardContextBuilder,
    @Inject(DATABASE) private readonly db: Database,
  ) {}

  async readToday(companyId: string): Promise<LiveMetrics> {
    const timeZone = await this.timeZoneOf(companyId);
    return this.metrics.read({ companyId, date: dayKey(new Date(), timeZone) });
  }

  /** Métricas ao vivo mais o contexto que a TV usa para meta e comparativo. */
  async readDashboard(companyId: string): Promise<DashboardState> {
    const timeZone = await this.timeZoneOf(companyId);
    const now = new Date();
    const today = dayKey(now, timeZone);

    const metrics = await this.metrics.read({ companyId, date: today });

    const context = await this.context.build({
      companyId,
      timeZone,
      today,
      revenueCentsToday: metrics.revenueCents,
      now,
    });

    return { metrics, context };
  }

  /**
   * Descarta o fuso em cache de uma empresa.
   *
   * Chamado quando as configurações mudam. O fuso define o que é "hoje" para
   * faturamento, meta, snapshot e gráfico por hora — deixar a correção esperar
   * o TTL faria a pessoa salvar, olhar a tela e concluir que não funcionou.
   */
  forget(companyId: string): void {
    this.timeZones.delete(companyId);
  }

  /**
   * O fuso é lido a cada conexão de socket e a cada tick — cachear evita uma
   * consulta por TV que reconecta.
   *
   * Com prazo de validade, e não para sempre: o valor **pode** mudar pela tela
   * de Configurações, e um cache sem invalidação transformava uma configuração
   * editável em algo que só valia depois de reiniciar a API.
   */
  private async timeZoneOf(companyId: string): Promise<string> {
    const cached = this.timeZones.get(companyId);
    if (cached && cached.expiresAt > Date.now()) return cached.value;

    const company = await runWithoutTenant(async () =>
      this.db.company.findUnique({ where: { id: companyId }, select: { timezone: true } }),
    );

    const timeZone = company?.timezone ?? "America/Sao_Paulo";
    this.timeZones.set(companyId, { value: timeZone, expiresAt: Date.now() + TIME_ZONE_TTL_MS });
    return timeZone;
  }
}
