import { describe, expect, it } from "vitest";
import { emptyContext, emptyMetrics, liveMetricsSchema, metricsTickSchema } from "./payloads";
import { companyChannel, companyRoom } from "./rooms";

/**
 * O contrato de tempo real é o único ponto onde a API e a TV precisam
 * concordar sem se importarem. Um campo a menos aqui não quebra compilação de
 * ninguém — quebra a tela, em produção, em silêncio.
 */
describe("métricas ao vivo", () => {
  it("o estado vazio satisfaz o próprio schema", () => {
    // Se `emptyMetrics` divergir do schema, toda TV que abre antes da primeira
    // venda renderiza a partir de um objeto inválido.
    expect(() => liveMetricsSchema.parse(emptyMetrics("2026-07-29"))).not.toThrow();
  });

  it("o gráfico por hora tem sempre 24 posições", () => {
    // A TV indexa por hora local direto no array. Com menos posições, as horas
    // finais do dia viram `undefined` no meio do render.
    expect(emptyMetrics("2026-07-29").hourlyRevenueCents).toHaveLength(24);

    const curto = { ...emptyMetrics("2026-07-29"), hourlyRevenueCents: [1, 2, 3] };
    expect(() => liveMetricsSchema.parse(curto)).toThrow();
  });

  it("recusa faturamento fracionado", () => {
    // Todo valor monetário trafega em centavos inteiros: JSON não tem decimal
    // exato, e arredondar no transporte produziria total que não fecha.
    const fracionado = { ...emptyMetrics("2026-07-29"), revenueCents: 10.5 };
    expect(() => liveMetricsSchema.parse(fracionado)).toThrow();
  });

  it("recusa data fora de YYYY-MM-DD", () => {
    expect(() => liveMetricsSchema.parse(emptyMetrics("29/07/2026"))).toThrow();
  });

  it("o tick completo — métricas mais contexto — é válido vazio", () => {
    const tick = { metrics: emptyMetrics("2026-07-29"), context: emptyContext() };

    expect(() => metricsTickSchema.parse(tick)).not.toThrow();
  });

  it("comparativo sem base nasce marcado como desconhecido", () => {
    // `known: false` é o que faz a TV escrever "sem base" em vez de fingir zero.
    const { yesterday, lastWeek, lastMonth } = emptyContext();

    expect([yesterday.known, lastWeek.known, lastMonth.known]).toEqual([false, false, false]);
  });
});

describe("endereçamento por empresa", () => {
  it("sala e canal derivam do mesmo identificador, com prefixos distintos", () => {
    // A sala é do Socket.IO, o canal é do Redis Pub/Sub. Colidir os dois faria
    // o worker publicar num lugar que o gateway não escuta.
    expect(companyRoom("abc")).toBe("company:abc");
    expect(companyChannel("abc")).toBe("realtime:company:abc");
    expect(companyRoom("abc")).not.toBe(companyChannel("abc"));
  });
});
