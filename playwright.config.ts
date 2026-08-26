import { defineConfig, devices } from "@playwright/test";

const APP_URL = process.env["E2E_APP_URL"] ?? "http://localhost:3000";

/**
 * Testes de ponta a ponta contra a aplicação rodando de verdade.
 *
 * Existem para cobrir o que teste de unidade não alcança: clique real, socket
 * real, pipeline real. Vários problemas desta base — dado que não atravessa a
 * fronteira de Server Component, estático que não é servido e deixa a página
 * sem hidratar — só apareciam com o navegador aberto.
 *
 * Não sobem os servidores: esperam web, API, Postgres e Redis já de pé. Subir
 * quatro processos aqui dentro tornaria a falha difícil de ler, e a saída do
 * `pnpm dev` é onde se enxerga o motivo real.
 */
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  // Um worker: as suítes compartilham banco, e paralelismo aqui produziria
  // interferência entre testes em vez de falha real.
  workers: 1,
  retries: process.env["CI"] ? 1 : 0,
  reporter: process.env["CI"] ? "github" : "list",
  timeout: 30_000,
  expect: { timeout: 10_000 },

  use: {
    baseURL: APP_URL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    locale: "pt-BR",
    timezoneId: "America/Sao_Paulo",
  },

  // Um projeto só: não há login, então não há sessão a preparar antes.
  projects: [
    {
      name: "dashboard",
      testIgnore: [/support\//],
      use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } },
    },
  ],
});
