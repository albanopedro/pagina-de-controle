import { Controller, Get, Header, Inject } from "@nestjs/common";
import type { ServiceMetrics } from "@sld/infrastructure";
import { NoRateLimit } from "../security/rate-limit.decorator";
import { SERVICE_METRICS } from "./observability.tokens";

/**
 * Exposição para o Prometheus.
 *
 * `@Public()` porque quem raspa é o coletor, não um usuário — e ele não tem
 * sessão. Em produção o acesso é restringido na rede, não aqui: exigir token
 * complicaria a configuração do coletor sem esconder nada sensível, já que a
 * métrica não carrega rótulo de empresa nem valor de venda.
 */
@Controller("metrics")
export class MetricsController {
  constructor(@Inject(SERVICE_METRICS) private readonly metrics: ServiceMetrics) {}
  @NoRateLimit()
  @Get()
  @Header("content-type", "text/plain; version=0.0.4; charset=utf-8")
  async scrape(): Promise<string> {
    return this.metrics.scrape();
  }
}
