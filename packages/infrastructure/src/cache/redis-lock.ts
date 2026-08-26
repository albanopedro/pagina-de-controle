import { randomUUID } from "node:crypto";
import type { Redis } from "./redis-client";

/**
 * Só libera o lock quem o adquiriu.
 *
 * Sem a comparação, um processo lento libera o lock que outro já pegou depois
 * da expiração — e aí dois donos ao mesmo tempo, exatamente o que o lock existia
 * para impedir.
 */
const RELEASE_SCRIPT = `
if redis.call("get", KEYS[1]) == ARGV[1] then
  return redis.call("del", KEYS[1])
end
return 0
`;

/**
 * Lock distribuído sobre Redis.
 *
 * Existe por causa do Mercado Livre: o refresh token é de uso único, e dois
 * processos renovando a mesma conexão ao mesmo tempo invalidam a credencial —
 * o segundo apresenta um token que o primeiro já queimou, e o vendedor precisa
 * reconectar a conta na mão.
 *
 * Não é um Redlock: uma instância só, sem quórum. Suficiente para serializar
 * trabalho de fundo, insuficiente para exclusão mútua com garantia forte — o
 * que este caso não exige, porque um refresh perdido é retomado no próximo ciclo.
 */
export class RedisLock {
  constructor(private readonly redis: Redis) {}

  /**
   * Executa `fn` com exclusividade. Devolve `undefined` sem executar quando
   * outro processo já detém o lock.
   */
  async runExclusive<T>(key: string, ttlMs: number, fn: () => Promise<T>): Promise<T | undefined> {
    const token = randomUUID();
    const acquired = await this.redis.set(`lock:${key}`, token, "PX", ttlMs, "NX");

    if (acquired !== "OK") return undefined;

    try {
      return await fn();
    } finally {
      await this.redis.eval(RELEASE_SCRIPT, 1, `lock:${key}`, token);
    }
  }
}
