import { Controller, Get, HttpCode, HttpStatus, Res } from "@nestjs/common";
import type { Response } from "express";
import { NoRateLimit } from "../security/rate-limit.decorator";
import { HealthRegistry } from "./health.registry";

@NoRateLimit()
@Controller("health")
export class HealthController {
  constructor(private readonly registry: HealthRegistry) {}

  /** Liveness: o processo está de pé? Usado pelo orquestrador para reiniciar. */
  @Get("live")
  @HttpCode(HttpStatus.OK)
  live() {
    return { status: "ok", uptime: Math.round(process.uptime()) };
  }

  /**
   * Readiness: o processo pode receber tráfego?
   * Responde 503 quando alguma dependência está fora, para o balanceador tirar
   * a réplica de rotação em vez de mandar requisição para o vazio.
   */
  @Get("ready")
  async ready(@Res({ passthrough: true }) response: Response) {
    const { healthy, checks } = await this.registry.checkAll();

    response.status(healthy ? HttpStatus.OK : HttpStatus.SERVICE_UNAVAILABLE);
    return { status: healthy ? "ok" : "down", checks };
  }
}
