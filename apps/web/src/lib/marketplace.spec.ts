import { describe, expect, it } from "vitest";
import { canaisVisiveis } from "./marketplace";

/**
 * Quais cartões de canal o Monitor Geral desenha.
 *
 * Vale testar porque a falha é silenciosa nos dois sentidos: um canal a menos
 * some com a venda do detalhamento sem tirá-la do total — e aí a soma dos
 * cartões não fecha com o número grande logo acima. Um canal a mais desenha um
 * cartão zerado que ninguém pediu.
 */
describe("canais visíveis no monitor", () => {
  it("Mercado Livre e Shopee aparecem mesmo sem venda nenhuma", () => {
    // Cartão vazio comunica "falta conectar". A ausência dele comunica que o
    // canal não existe no produto, que é falso.
    expect(canaisVisiveis([])).toEqual(["MERCADO_LIVRE", "SHOPEE"]);
  });

  it("um canal com movimento entra junto, para o detalhamento fechar com o total", () => {
    // Sem isto, a venda do simulador existiria no faturamento do topo e em
    // lugar nenhum abaixo.
    expect(canaisVisiveis(["FAKE"])).toEqual(["MERCADO_LIVRE", "SHOPEE", "FAKE"]);
  });

  it("não duplica um canal fixo que também teve venda", () => {
    // O caso comum quando o Mercado Livre está conectado de verdade: ele está
    // na lista fixa e também no recorte por canal. Dois cartões do mesmo canal
    // dividiriam o mesmo faturamento em duas colunas.
    expect(canaisVisiveis(["MERCADO_LIVRE", "SHOPEE"])).toEqual(["MERCADO_LIVRE", "SHOPEE"]);
  });

  it("os fixos vêm sempre primeiro, em ordem estável", () => {
    // A TV fica aberta o dia todo: um canal que troca de posição a cada venda
    // faz quem olha de relance ler o número errado.
    expect(canaisVisiveis(["MAGALU", "AMAZON"])).toEqual([
      "MERCADO_LIVRE",
      "SHOPEE",
      "MAGALU",
      "AMAZON",
    ]);
  });
});
