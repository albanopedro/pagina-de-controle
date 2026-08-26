import { Global, Module } from "@nestjs/common";
import { APP_INTERCEPTOR } from "@nestjs/core";
import { ServiceMetrics } from "@sld/infrastructure";
import { MetricsController } from "./metrics.controller";
import { SERVICE_METRICS } from "./observability.tokens";
import { TraceInterceptor } from "./trace.interceptor";

/**
 * Correlação e métricas.
 *
 * O interceptor é global e roda antes de qualquer handler, então toda linha de
 * log de uma requisição já sai com o mesmo `traceId` — inclusive as do worker,
 * porque o identificador viaja dentro do job.
 */
@Global()
@Module({
  controllers: [MetricsController],
  providers: [
    { provide: SERVICE_METRICS, useFactory: () => new ServiceMetrics() },
    { provide: APP_INTERCEPTOR, useClass: TraceInterceptor },
  ],
  exports: [SERVICE_METRICS],
})
export class ObservabilityModule {}
