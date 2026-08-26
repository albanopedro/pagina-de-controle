import type { Redis } from "./redis-client";

export type RateLimitVerdict = {
  allowed: boolean;
  /** Quantas requisições ainda cabem na janela. */
  remaining: number;
  /** Segundos até a janela virar. Vira o cabeçalho `Retry-After`. */
  resetSeconds: number;
  limit: number;
};

/**
 * Limite de requisições por janela deslizante, em Redis.
 *
 * Janela deslizante e não fixa: com janela fixa, quem dispara no fim de uma e no
 * início da outra passa o dobro do limite em poucos segundos — o pico que o
 * limite existia para conter acontece exatamente na virada.
 *
 * A implementação usa dois baldes e pondera o anterior pela fração da janela que
 * ainda o alcança. É aproximado, mas custa dois inteiros por chave, contra um
 * registro por requisição de um log deslizante exato.
 */
export class RedisRateLimiter {
  constructor(private readonly redis: Redis) {}

  async consume(key: string, limit: number, windowSeconds: number): Promise<RateLimitVerdict> {
    const windowMs = windowSeconds * 1000;
    const now = Date.now();
    const currentWindow = Math.floor(now / windowMs);

    const currentKey = `rl:${key}:${currentWindow}`;
    const previousKey = `rl:${key}:${currentWindow - 1}`;

    const pipeline = this.redis.pipeline();
    pipeline.incr(currentKey);
    // TTL de duas janelas: a anterior precisa sobreviver para ser ponderada.
    pipeline.expire(currentKey, windowSeconds * 2);
    pipeline.get(previousKey);

    const results = await pipeline.exec();

    const current = Number(results?.[0]?.[1] ?? 0);
    const previous = Number(results?.[2]?.[1] ?? 0);

    // Quanto da janela anterior ainda “pesa”: no início da janela nova ela conta
    // quase inteira; no fim, quase nada.
    const elapsedFraction = (now % windowMs) / windowMs;
    const weighted = previous * (1 - elapsedFraction) + current;

    const resetSeconds = Math.ceil((windowMs - (now % windowMs)) / 1000);

    return {
      allowed: weighted <= limit,
      remaining: Math.max(0, Math.floor(limit - weighted)),
      resetSeconds,
      limit,
    };
  }
}
