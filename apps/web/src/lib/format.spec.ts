import { describe, expect, it } from "vitest";
import {
  formatDelta,
  formatDuration,
  formatInteger,
  formatInterval,
  formatMoney,
  formatMoneyCompact,
  formatTime,
} from "./format";

/**
 * A camada mais barata de testar e a que mais aparece na tela.
 *
 * O projeto já teve um defeito exatamente aqui: os pontos do gráfico chegavam em
 * reais e o eixo formatava como centavos, dividindo por cem duas vezes. Passou
 * por revisão porque "R$ 12,34" e "R$ 0,12" são igualmente plausíveis num
 * gráfico — só quem conhecia o número de fora perceberia.
 */
describe("dinheiro", () => {
  it("recebe centavos, não reais", () => {
    // A prova contra a divisão dupla: 123456 centavos são R$ 1.234,56.
    expect(formatMoney(123_456)).toContain("1.234,56");
    expect(formatMoney(100)).toContain("1,00");
    expect(formatMoney(1)).toContain("0,01");
  });

  it("zero é R$ 0,00, nunca vazio nem traço", () => {
    // Faturamento zerado é informação: significa que o dia não começou. Espaço
    // em branco no lugar leria como defeito da tela.
    expect(formatMoney(0)).toContain("0,00");
  });

  it("respeita a moeda da empresa", () => {
    // Configurações oferece BRL, USD e EUR. Formatar tudo como real faria a
    // tela mentir para quem escolheu outra.
    expect(formatMoney(1000, "USD")).not.toEqual(formatMoney(1000, "BRL"));
  });

  it("valor negativo mantém o sinal", () => {
    // Devolução derruba o faturamento do dia; esconder o sinal transformaria
    // uma queda em alta.
    expect(formatMoney(-5000)).toContain("-");
  });

  it("a forma compacta continua sendo a mesma grandeza", () => {
    // Usada no eixo do gráfico, onde não cabe o valor inteiro. Se divergir da
    // forma longa em ordem de grandeza, o gráfico e o cartão ao lado dele
    // contam histórias diferentes.
    expect(formatMoneyCompact(1_234_500)).toMatch(/12/);
  });
});

describe("inteiros", () => {
  it("separa milhar, porque a TV é lida de longe", () => {
    expect(formatInteger(12_345)).toBe("12.345");
  });
});

describe("variação", () => {
  it("positivo sai com sinal explícito", () => {
    // A cor sozinha não serve: daltonismo e TV mal calibrada. O sinal é o que
    // sobra quando a cor falha.
    expect(formatDelta(75.5)).toBe("+75,5%");
  });

  it("negativo sai com o próprio sinal, sem duplicar", () => {
    expect(formatDelta(-12.3)).toBe("-12,3%");
  });

  it("sem base de comparação mostra traço, nunca zero", () => {
    // Zero em "variação" leria como "não mudou nada", quando a verdade é "não
    // há com o que comparar" — um dia sem snapshot de ontem.
    expect(formatDelta(undefined)).toBe("—");
  });
});

describe("duração", () => {
  it("segundos, minutos e horas em linguagem de operação", () => {
    expect(formatDuration(45_000)).toBe("45 s");
    expect(formatDuration(12 * 60_000)).toBe("12 min");
    expect(formatDuration(65 * 60_000)).toBe("1 h 05");
  });

  it("sem valor mostra traço", () => {
    expect(formatDuration(undefined)).toBe("—");
  });
});

describe("intervalo entre vendas", () => {
  it("abaixo de meio minuto não vira zero", () => {
    // "0 min" leria como "sem intervalo", que é o oposto de "vendeu duas vezes
    // em segundos".
    expect(formatInterval(20_000)).toBe("<1 min");
  });

  it("arredonda para o minuto mais próximo a partir da metade", () => {
    // A fronteira, fixada de propósito: 30 s vira "1 min" e não "<1 min". As
    // duas leituras são defensáveis; o que não pode é mudar sem ninguém notar.
    expect(formatInterval(29_000)).toBe("<1 min");
    expect(formatInterval(30_000)).toBe("1 min");
  });

  it("hora cheia não mostra os minutos", () => {
    expect(formatInterval(2 * 60 * 60_000)).toBe("2 h");
    expect(formatInterval(90 * 60_000)).toBe("1 h 30 min");
  });

  it("nulo e não-positivo mostram traço", () => {
    // Menos de duas vendas no dia não tem intervalo a mostrar.
    expect(formatInterval(null)).toBe("—");
    expect(formatInterval(0)).toBe("—");
  });
});

describe("hora", () => {
  it("é a do fuso da empresa, não a do servidor", () => {
    // O relógio da TV é uma das duas provas de que a tela não travou. Mostrar
    // a hora de São Paulo para quem opera em Manaus torna a prova enganosa.
    const instante = new Date("2026-08-11T15:00:00.000Z");

    expect(formatTime(instante, "America/Sao_Paulo")).toBe("12:00");
    expect(formatTime(instante, "America/Manaus")).toBe("11:00");
  });
});
