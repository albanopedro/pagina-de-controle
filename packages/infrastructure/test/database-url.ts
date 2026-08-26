import { loadRootEnv } from "@sld/contracts/node";

loadRootEnv();

/**
 * O Postgres dos testes — obrigatoriamente **outro** que não o de
 * desenvolvimento.
 *
 * Companheiro de `testRedisUrl()`, para o mesmo problema: apontar o teste para
 * o banco errado por engano. Aqui o efeito seria pior — `deleteMany` e
 * migrations contra dado de verdade, não um cache que o Postgres reconstrói —
 * e por isso já existia a variável separada (`TEST_DATABASE_URL`). O que
 * faltava era a mesma comparação explícita que o lado do Redis ganhou: sem
 * ela, bastaria copiar `DATABASE_URL` para `TEST_DATABASE_URL` e o defeito
 * passaria batido até alguém rodar a suíte contra o banco que está de pé.
 */
export function testDatabaseUrl(): string {
  const testUrl = process.env["TEST_DATABASE_URL"];

  if (!testUrl) {
    throw new Error(
      "TEST_DATABASE_URL não definida. Os testes de integração fazem deleteMany e rodam " +
        "migrations — precisam de um banco próprio. Veja a seção de testes no README.",
    );
  }

  if (normalize(testUrl) === normalize(process.env["DATABASE_URL"] ?? "")) {
    throw new Error(
      `TEST_DATABASE_URL aponta para o mesmo banco que DATABASE_URL (${testUrl}). Os testes ` +
        "de integração apagam dado (deleteMany) e aplicam migrations — contra o banco de " +
        "desenvolvimento isso destrói trabalho de quem estiver usando o painel.",
    );
  }

  return testUrl;
}

/** Ignora a query string (`?schema=public`): o que identifica o banco é o resto. */
function normalize(url: string): string {
  if (!url) return "";
  return url.split("?")[0] ?? "";
}
