import { Redis, type RedisOptions } from "ioredis";

export type RedisFactoryOptions = {
  url: string;
  /** Prefixo lógico — permite dev e teste dividirem a mesma instância. */
  keyPrefix?: string;
};

/**
 * Conexão Redis.
 *
 * `maxRetriesPerRequest: null` é exigência do BullMQ, que gerencia o próprio
 * ciclo de vida de comandos bloqueantes; com o padrão do ioredis, os workers
 * morrem em qualquer soluço de rede.
 */
export function createRedis({ url, keyPrefix }: RedisFactoryOptions): Redis {
  const options: RedisOptions = {
    maxRetriesPerRequest: null,
    enableReadyCheck: true,
    // Reconexão com espera crescente, teto de 3s: uma TV aberta por semanas não
    // pode desistir, mas também não deve martelar o servidor durante um deploy.
    retryStrategy: (attempt) => Math.min(attempt * 200, 3_000),
    ...(keyPrefix ? { keyPrefix } : {}),
  };

  return new Redis(url, options);
}

export type { Redis };
