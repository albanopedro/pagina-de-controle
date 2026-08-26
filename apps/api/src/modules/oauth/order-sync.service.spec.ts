import { describe, expect, it } from "vitest";
import { syncWindowStart } from "./order-sync.service";

const MINUTO = 60 * 1000;
const HORA = 60 * MINUTO;
const DIA = 24 * HORA;

/**
 * A janela da varredura é o que decide se uma venda aparece na TV.
 *
 * Esta instalação não recebe webhook — escuta em `127.0.0.1`, e o marketplace
 * não alcança. Então este cálculo é o **único** caminho de uma venda nova até a
 * tela depois do backfill inicial. Errar para menos perde venda em silêncio;
 * errar para mais transforma uma passagem de rotina num backfill.
 */
describe("janela da varredura de pedidos", () => {
  const agora = new Date("2026-08-11T12:00:00.000Z");

  it("volta antes da última sincronização, para o pedido da borda não se perder", () => {
    const ultima = new Date(agora.getTime() - 2 * MINUTO);

    const inicio = syncWindowStart(ultima, agora);

    // Relógios divergem e o marketplace registra a atualização com atraso: sem
    // sobreposição, um pedido gravado no instante exato da marca d'água não
    // entra nem na passagem anterior nem na seguinte.
    expect(inicio.getTime()).toBeLessThan(ultima.getTime());
  });

  it("não volta mais que o horizonte do backfill, mesmo após dias parado", () => {
    // Máquina desligada nas férias. Sem teto, a primeira passagem varreria
    // meses de conta no meio do expediente.
    const ultima = new Date(agora.getTime() - 120 * DIA);

    const inicio = syncWindowStart(ultima, agora);

    expect(inicio.getTime()).toBe(agora.getTime() - 30 * DIA);
  });

  it("na operação normal, a janela é curta", () => {
    const ultima = new Date(agora.getTime() - MINUTO);

    const inicio = syncWindowStart(ultima, agora);
    const janelaMinutos = (agora.getTime() - inicio.getTime()) / MINUTO;

    // Curta o bastante para a resposta do marketplace ser pequena a cada
    // minuto, e larga o bastante para absorver atraso de registro.
    expect(janelaMinutos).toBeGreaterThan(1);
    expect(janelaMinutos).toBeLessThanOrEqual(15);
  });

  it("nunca devolve um instante no futuro", () => {
    // Marca d'água adiantada acontece com relógio dessincronizado. Uma janela
    // que começa no futuro não devolveria pedido nenhum — a tela congelaria
    // sem erro, que é exatamente o defeito que esta varredura existe para
    // evitar.
    const ultima = new Date(agora.getTime() + HORA);

    expect(syncWindowStart(ultima, agora).getTime()).toBeLessThanOrEqual(agora.getTime());
  });
});
