import { describe, expect, it } from "vitest";
import { InvariantViolationError } from "../errors/domain-error";
import { Money } from "./money";

describe("Money", () => {
  it("soma sem erro de ponto flutuante", () => {
    const total = Money.sum([Money.fromMajorUnit(0.1), Money.fromMajorUnit(0.2)]);

    expect(total.cents).toBe(30);
    expect(total.majorUnit).toBe(0.3);
  });

  it("arredonda ao centavo ao converter da unidade principal", () => {
    expect(Money.fromMajorUnit(26.005).cents).toBe(2601);
    expect(Money.fromMajorUnit(26.004).cents).toBe(2600);
  });

  it("recusa centavos fracionados", () => {
    expect(() => Money.fromCents(10.5)).toThrow(InvariantViolationError);
  });

  it("recusa operação entre moedas diferentes", () => {
    const brl = Money.fromCents(100, "BRL");
    const usd = Money.fromCents(100, "USD");

    expect(() => brl.plus(usd)).toThrow(InvariantViolationError);
  });

  it("permite resultado negativo em subtração", () => {
    expect(Money.fromCents(100).minus(Money.fromCents(150)).cents).toBe(-50);
  });

  it("recusa divisão por zero", () => {
    expect(() => Money.fromCents(100).dividedBy(0)).toThrow(InvariantViolationError);
  });

  it("soma de lista vazia é zero", () => {
    expect(Money.sum([]).isZero).toBe(true);
  });
});
