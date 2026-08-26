import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { testRedisUrl } from "../../test/redis-url";
import { createRedis, type Redis } from "./redis-client";
import { RedisRateLimiter } from "./redis-rate-limiter";

// Redis próprio: os `flushdb()` abaixo ignoram `keyPrefix`. Ver
// `test/redis-url.ts`.
const redis: Redis = createRedis({ url: testRedisUrl(), keyPrefix: "spec-rl:" });
const limiter = new RedisRateLimiter(redis);

describe("RedisRateLimiter", () => {
  beforeEach(async () => {
    await redis.flushdb();
    vi.useRealTimers();
  });

  afterAll(async () => {
    await redis.flushdb();
    redis.disconnect();
    vi.useRealTimers();
  });

  it("libera enquanto está dentro do limite", async () => {
    const first = await limiter.consume("chave", 3, 60);
    const second = await limiter.consume("chave", 3, 60);

    expect(first.allowed).toBe(true);
    expect(second.allowed).toBe(true);
    expect(second.remaining).toBe(1);
  });

  it("bloqueia ao ultrapassar o limite", async () => {
    for (let index = 0; index < 3; index += 1) await limiter.consume("chave", 3, 60);

    const excedente = await limiter.consume("chave", 3, 60);

    expect(excedente.allowed).toBe(false);
    expect(excedente.remaining).toBe(0);
  });

  it("chaves diferentes não compartilham cota", async () => {
    for (let index = 0; index < 3; index += 1) await limiter.consume("empresa-a", 3, 60);

    expect((await limiter.consume("empresa-b", 3, 60)).allowed).toBe(true);
  });

  it("informa quantos segundos faltam para a janela virar", async () => {
    const verdict = await limiter.consume("chave", 10, 60);

    expect(verdict.resetSeconds).toBeGreaterThan(0);
    expect(verdict.resetSeconds).toBeLessThanOrEqual(60);
  });

  it("a janela anterior ainda pesa logo após a virada", async () => {
    // Congelado no fim de uma janela: as três requisições caem toda no mesmo balde.
    vi.useFakeTimers();
    vi.setSystemTime(new Date(60_000 * 100 - 1_000));

    for (let index = 0; index < 3; index += 1) await limiter.consume("chave", 3, 60);

    // 6s depois da virada: 90% da janela anterior ainda conta, então o limite
    // segue estourado. Com janela fixa, aqui o contador zeraria e o pico passaria.
    vi.setSystemTime(new Date(60_000 * 100 + 6_000));

    expect((await limiter.consume("chave", 3, 60)).allowed).toBe(false);
  });

  it("a janela anterior deixa de pesar quando a nova avança", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(60_000 * 200 - 1_000));

    for (let index = 0; index < 3; index += 1) await limiter.consume("chave", 3, 60);

    // 54s dentro da janela nova: a anterior pesa só 10%, e há espaço de novo.
    vi.setSystemTime(new Date(60_000 * 200 + 54_000));

    expect((await limiter.consume("chave", 3, 60)).allowed).toBe(true);
  });
});
