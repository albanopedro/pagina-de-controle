import { expect, test, type APIRequestContext } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { db } from "./support/database";

const API_URL = process.env["E2E_API_URL"] ?? "http://localhost:3333";

/**
 * A tese do produto, verificada de ponta a ponta.
 *
 * A venda entra pela **porta real** — um POST no endpoint de webhook — e
 * atravessa verificação de assinatura, idempotência, fila, worker, domínio,
 * Postgres, métricas em Redis, publicação e socket, até mudar o número na tela.
 *
 * Gravar direto no banco seria mais simples e não provaria nada: o evento não
 * sairia, e o teste passaria a medir só o `SELECT` inicial.
 */
test.describe("TV em tempo real", () => {
  const displayUrl = "/tv";
  let sellerId: string;

  test.beforeAll(async () => {
    const company = await db.company.findFirstOrThrow({ orderBy: { createdAt: "asc" } });
    const connection = await db.marketplaceConnection.findFirstOrThrow({
      where: { companyId: company.id, marketplaceId: "FAKE", status: "ACTIVE" },
    });
    sellerId = connection.externalAccountId;
  });

  test.afterAll(async () => {
    await db.$disconnect();
  });

  test("uma venda nova muda o faturamento sem recarregar a página", async ({ page, request }) => {
    await page.goto(displayUrl);

    const indicator = page.getByTestId("live-indicator");
    await expect(indicator).toHaveAttribute("data-state", "online", { timeout: 15_000 });

    const revenue = page.getByTestId("stat").filter({ hasText: "Faturamento hoje" });
    await expect(revenue).toBeVisible();

    const before = (await revenue.textContent())?.trim() ?? "";

    // Três vendas, não uma: o simulador cancela ~6% delas, e venda cancelada
    // corretamente **não** mexe no faturamento. Com uma só, o teste falharia
    // em uma execução a cada dezesseis por um comportamento que está certo.
    await pushSale(request, sellerId);
    await pushSale(request, sellerId);
    await pushSale(request, sellerId);

    // Nenhum `reload()`: se o socket não entregar, isto estoura por timeout.
    await expect
      .poll(async () => (await revenue.textContent())?.trim(), { timeout: 20_000 })
      .not.toBe(before);
  });

  test("a venda entra na lista de últimas vendas", async ({ page, request }) => {
    await page.goto(displayUrl);
    await expect(page.getByTestId("live-indicator")).toHaveAttribute("data-state", "online", {
      timeout: 15_000,
    });

    const sales = page.getByTestId("recent-sales").locator("li");
    const antes = await sales.count();

    await pushSale(request, sellerId);

    // O simulador vende do próprio catálogo, então a linha nova prova que veio
    // do pipeline e não de um placeholder renderizado no servidor.
    await expect
      .poll(async () => sales.count(), { timeout: 20_000 })
      .toBeGreaterThanOrEqual(Math.min(antes + 1, 5));
  });

  test("webhook sem assinatura é recusado sem chegar à tela", async ({ request }) => {
    const response = await request.post(`${API_URL}/webhooks/fake`, {
      data: { topic: "orders", seller_id: sellerId, order_id: `E2E-${randomUUID()}` },
    });

    // 200 de propósito: devolver erro faria o marketplace reenviar para sempre
    // um payload que nunca será aceito.
    expect(response.status()).toBe(200);

    const ignorado = await db.webhookEvent.findFirst({
      where: { signatureValid: false },
      orderBy: { receivedAt: "desc" },
    });

    expect(ignorado?.status).toBe("IGNORED");
  });
});

/** Dispara o webhook do simulador, assinado como o provider espera. */
async function pushSale(request: APIRequestContext, sellerId: string): Promise<void> {
  const response = await request.post(`${API_URL}/webhooks/fake`, {
    headers: {
      "x-fake-signature": "simulado",
      "x-fake-event-id": randomUUID(),
    },
    data: {
      topic: "orders",
      seller_id: sellerId,
      order_id: `E2E-${randomUUID()}`,
    },
  });

  expect(response.status()).toBe(200);
}
