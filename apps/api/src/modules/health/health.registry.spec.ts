import { describe, expect, it, vi } from "vitest";
import { HealthRegistry, type HealthIndicator } from "./health.registry";

const indicador = (name: string, check: HealthIndicator["check"]): HealthIndicator => ({
  name,
  check,
});

describe("HealthRegistry", () => {
  it("reporta ok quando todas as dependências respondem", async () => {
    const registry = new HealthRegistry();
    registry.register(indicador("redis", async () => "ok"));
    registry.register(indicador("postgres", async () => "ok"));

    await expect(registry.checkAll()).resolves.toEqual({
      healthy: true,
      checks: { redis: "ok", postgres: "ok" },
    });
  });

  /**
   * O caso que motivou o prazo.
   *
   * Com o Redis derrubado, o ioredis reconecta para sempre e o `ping()` não
   * resolve nem rejeita. Antes disto a requisição de readiness ficava pendurada
   * indefinidamente — verificado contra o serviço real, não em teoria.
   */
  it("trata dependência pendurada como fora, sem esperar por ela", async () => {
    vi.useFakeTimers();
    const registry = new HealthRegistry();
    registry.register(indicador("postgres", async () => "ok"));
    registry.register(indicador("redis", () => new Promise<never>(() => {})));

    const resultado = registry.checkAll();
    await vi.advanceTimersByTimeAsync(2_000);

    await expect(resultado).resolves.toEqual({
      healthy: false,
      checks: { postgres: "ok", redis: "down" },
    });
    vi.useRealTimers();
  });

  it("trata exceção na verificação como fora, e não como erro do servidor", async () => {
    const registry = new HealthRegistry();
    registry.register(indicador("redis", () => Promise.reject(new Error("ECONNREFUSED"))));

    await expect(registry.checkAll()).resolves.toEqual({
      healthy: false,
      checks: { redis: "down" },
    });
  });
});
