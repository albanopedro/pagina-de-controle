import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { testRedisUrl } from "../../test/redis-url";
import { createRedis, type Redis } from "./redis-client";
import { RedisLock } from "./redis-lock";

// Redis próprio: os `flushdb()` abaixo ignoram `keyPrefix` e apagam o banco
// inteiro. Ver `test/redis-url.ts`.
const redis: Redis = createRedis({ url: testRedisUrl(), keyPrefix: "spec-lock:" });
const lock = new RedisLock(redis);

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("RedisLock", () => {
  beforeEach(async () => {
    await redis.flushdb();
  });

  afterAll(async () => {
    await redis.flushdb();
    redis.disconnect();
  });

  it("executa e devolve o resultado quando o lock está livre", async () => {
    expect(await lock.runExclusive("conn-1", 5_000, async () => "feito")).toBe("feito");
  });

  it("só um de dois concorrentes executa", async () => {
    let executions = 0;

    const contender = async () =>
      lock.runExclusive("conn-1", 5_000, async () => {
        executions += 1;
        await sleep(50);
        return "ok";
      });

    const [a, b] = await Promise.all([contender(), contender()]);

    // É esta garantia que impede dois refreshes simultâneos de queimar o
    // refresh token de uso único do Mercado Livre.
    expect(executions).toBe(1);
    expect([a, b].filter(Boolean)).toHaveLength(1);
    expect([a, b]).toContain(undefined);
  });

  it("libera o lock ao terminar", async () => {
    await lock.runExclusive("conn-1", 5_000, async () => "primeiro");

    expect(await lock.runExclusive("conn-1", 5_000, async () => "segundo")).toBe("segundo");
  });

  it("libera o lock mesmo quando a execução falha", async () => {
    await expect(
      lock.runExclusive("conn-1", 5_000, async () => {
        throw new Error("API do marketplace fora do ar");
      }),
    ).rejects.toThrow("API do marketplace fora do ar");

    // Sem isto, uma falha travaria a renovação daquela conexão até o TTL expirar.
    expect(await lock.runExclusive("conn-1", 5_000, async () => "depois")).toBe("depois");
  });

  it("conexões diferentes não competem entre si", async () => {
    const [a, b] = await Promise.all([
      lock.runExclusive("conn-1", 5_000, async () => sleep(30).then(() => "a")),
      lock.runExclusive("conn-2", 5_000, async () => sleep(30).then(() => "b")),
    ]);

    expect([a, b]).toEqual(["a", "b"]);
  });

  it("o lock expira sozinho se o processo morrer", async () => {
    await redis.set("lock:conn-1", "de-um-processo-morto", "PX", 80);

    expect(await lock.runExclusive("conn-1", 5_000, async () => "cedo")).toBeUndefined();
    await sleep(120);
    expect(await lock.runExclusive("conn-1", 5_000, async () => "depois")).toBe("depois");
  });

  it("não libera lock que pertence a outro dono", async () => {
    // Simula o caso perigoso: o lock expirou, outro processo pegou, e o
    // primeiro tenta liberar ao terminar.
    await lock.runExclusive("conn-1", 5_000, async () => {
      await redis.set("lock:conn-1", "de-outro-processo");
      return "ok";
    });

    expect(await redis.get("lock:conn-1")).toBe("de-outro-processo");
  });
});
