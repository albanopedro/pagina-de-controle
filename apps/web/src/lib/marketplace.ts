/** Nome de exibição dos canais. O enum do banco não é texto de interface. */
export const MARKETPLACE_LABEL: Record<string, string> = {
  MERCADO_LIVRE: "Mercado Livre",
  SHOPEE: "Shopee",
  AMAZON: "Amazon",
  MAGALU: "Magalu",
  FAKE: "Simulador",
};

/** Canais que sempre ganham cartão, mesmo sem conexão nem venda. */
const CANAIS_FIXOS = ["MERCADO_LIVRE", "SHOPEE"];

/**
 * Quais canais ganham cartão no Monitor Geral.
 *
 * Mercado Livre e Shopee aparecem sempre, mesmo zerados: são o alvo do produto,
 * e um cartão vazio comunica "falta conectar" melhor do que a ausência dele.
 *
 * Qualquer outro canal com movimento no dia entra junto — **sem isso, uma venda
 * existiria no total e em lugar nenhum do detalhamento**, e a soma dos cartões
 * não fecharia com o faturamento exibido logo acima. É o tipo de divergência que
 * ninguém reporta como defeito: só desconfia do painel inteiro.
 */
export function canaisVisiveis(comMovimento: readonly string[]): string[] {
  return [...CANAIS_FIXOS, ...comMovimento.filter((id) => !CANAIS_FIXOS.includes(id))];
}
