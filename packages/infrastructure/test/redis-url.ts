import { loadRootEnv } from "@sld/contracts/node";

loadRootEnv();

/**
 * O Redis dos testes — obrigatoriamente **outro** que não o da aplicação.
 *
 * As suítes chamam `flushdb()` entre casos, e `flushdb` não conhece
 * `keyPrefix`: ele apaga o banco inteiro. Enquanto os specs liam `REDIS_URL`,
 * rodar `pnpm test` com o painel aberto zerava as métricas quentes do dia —
 * o faturamento sumia da TV mesmo com os pedidos intactos no Postgres, porque
 * nada reconstrói o cache a partir do banco durante o dia.
 *
 * O Postgres já tinha essa separação (`TEST_DATABASE_URL`), e é a mesma ideia:
 * teste não escreve onde alguém está trabalhando. Num Redis, "outro banco"
 * costuma ser outro índice na mesma instância — `redis://localhost:6379/1`.
 *
 * A comparação com `REDIS_URL` é o que dá valor a isto. Sem ela, bastaria
 * alguém copiar a URL de desenvolvimento para o `TEST_REDIS_URL` e o defeito
 * voltaria calado, do mesmo jeito que estava.
 */
export function testRedisUrl(): string {
  const testUrl = process.env["TEST_REDIS_URL"];

  if (!testUrl) {
    throw new Error(
      "TEST_REDIS_URL não definida. Os testes chamam `flushdb()` e apagariam o Redis " +
        "da aplicação — use outro índice na mesma instância, por exemplo " +
        "redis://localhost:6379/1. Veja a seção de testes no README.",
    );
  }

  if (normalize(testUrl) === normalize(process.env["REDIS_URL"] ?? "")) {
    throw new Error(
      `TEST_REDIS_URL aponta para o mesmo Redis que REDIS_URL (${testUrl}). Os testes ` +
        "chamam `flushdb()`: isso apagaria as métricas do dia de quem estiver com o " +
        "painel aberto. Troque o índice do banco, por exemplo .../1.",
    );
  }

  return testUrl;
}

/**
 * `redis://host:6379` e `redis://host:6379/0` são o mesmo banco.
 *
 * Sem normalizar, a checagem acima passaria batido justamente na forma mais
 * provável de alguém escrever a URL do banco 0 por engano.
 */
function normalize(url: string): string {
  if (!url) return "";

  try {
    const parsed = new URL(url);
    const db = parsed.pathname.replace(/^\//, "") || "0";
    return `${parsed.protocol}//${parsed.host}/${db}`;
  } catch {
    return url;
  }
}
