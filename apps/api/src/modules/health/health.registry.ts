import { Injectable } from "@nestjs/common";

export type HealthStatus = "ok" | "down";

/**
 * Prazo de cada verificação de readiness.
 *
 * Dois segundos: folgado para um `PING` no Redis ou um `SELECT 1` no Postgres
 * em máquina local, e curto o bastante para quem perguntou receber resposta
 * enquanto ainda está olhando.
 */
const PRAZO_MS = 2_000;

export interface HealthIndicator {
  readonly name: string;
  check(): Promise<HealthStatus>;
}

/**
 * Registro de verificações de readiness.
 *
 * Cada módulo de infraestrutura registra a sua na inicialização, então o
 * controller não precisa conhecer Postgres, Redis ou o que vier depois.
 */
@Injectable()
export class HealthRegistry {
  private readonly indicators: HealthIndicator[] = [];

  register(indicator: HealthIndicator): void {
    this.indicators.push(indicator);
  }

  async checkAll(): Promise<{ healthy: boolean; checks: Record<string, HealthStatus> }> {
    const results = await Promise.all(
      this.indicators.map(
        async (indicator) => [indicator.name, await this.comPrazo(indicator)] as const,
      ),
    );

    return {
      healthy: results.every(([, status]) => status === "ok"),
      checks: Object.fromEntries(results),
    };
  }

  /**
   * Uma dependência muda ou fora responde "down"; **pendurada** também.
   *
   * Sem isto, derrubar o Redis pendurava a requisição para sempre: o ioredis
   * reconecta indefinidamente e o `ping()` nunca resolve nem rejeita. Medido —
   * `/health/ready` deixou de responder por completo, e quem depende dele
   * (supervisor, balanceador, quem estiver diagnosticando) ficava esperando sem
   * nunca saber o motivo.
   *
   * O ponto de um endpoint de prontidão é responder rápido. Uma verificação que
   * demora mais que o prazo **é** uma dependência indisponível, tenha ela caído
   * ou só travado: para quem consome, dá no mesmo.
   */
  private async comPrazo(indicator: HealthIndicator): Promise<HealthStatus> {
    let expirar: ReturnType<typeof setTimeout> | undefined;

    try {
      return await Promise.race([
        indicator.check(),
        new Promise<HealthStatus>((resolve) => {
          expirar = setTimeout(() => resolve("down"), PRAZO_MS);
        }),
      ]);
    } catch {
      // Verificação que estoura exceção é dependência fora. Deixar propagar
      // viraria 500, e 500 não diz a quem lê que o problema é a dependência.
      return "down";
    } finally {
      if (expirar) clearTimeout(expirar);
    }
  }
}
