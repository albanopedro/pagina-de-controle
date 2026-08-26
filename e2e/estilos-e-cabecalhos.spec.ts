import { expect, test } from "@playwright/test";

/**
 * A página tem que chegar **estilizada** ao navegador.
 *
 * Existe por causa de um defeito que passou por toda a verificação e só apareceu
 * na tela de quem ia usar: em `http://`, a CSP mandava `upgrade-insecure-requests`
 * e o middleware mandava HSTS. O navegador então pedia o CSS e o JavaScript em
 * `https://localhost:3000`, onde não existe TLS, e a página vinha crua — HTML
 * sem estilo nenhum.
 *
 * O que o tornou caro foi ser invisível: o Chromium abre exceção para
 * `localhost` e ignora a diretiva, o Safari não. Metade dos navegadores mostrava
 * tudo certo. Daí o teste checar as duas pontas — o cabeçalho que causa e o
 * estilo que de fato foi aplicado —, porque só o cabeçalho não prova que a folha
 * chegou, e só o estilo não diz o motivo quando quebra.
 */
test.describe("Estilos e cabeçalhos de segurança", () => {
  test("em http, não pede upgrade para https nem manda HSTS", async ({ page }) => {
    const resposta = await page.goto("/monitor");
    const cabecalhos = resposta?.headers() ?? {};

    expect(cabecalhos["content-security-policy"]).toBeTruthy();
    expect(cabecalhos["content-security-policy"]).not.toContain("upgrade-insecure-requests");
    expect(cabecalhos["strict-transport-security"]).toBeUndefined();
  });

  test("a folha de estilo é aplicada de verdade", async ({ page }) => {
    await page.goto("/monitor");

    // O `<body>` sem CSS fica com o fundo transparente padrão do navegador.
    // Qualquer cor resolvida aqui só existe se a folha chegou e foi aceita.
    const fundo = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(fundo).not.toBe("rgba(0, 0, 0, 0)");
    expect(fundo).not.toBe("");

    // O título usa a fonte do produto; sem CSS o navegador cai no serifado
    // padrão, que foi exatamente o sintoma observado.
    const fonte = await page.evaluate(() => getComputedStyle(document.body).fontFamily);
    expect(fonte.toLowerCase()).not.toBe("times");
    expect(fonte.toLowerCase()).not.toContain("times new roman");
  });

  test("todo arquivo estático da página é servido", async ({ page }) => {
    const falhas: string[] = [];

    // Só `/_next/static/`: é onde vivem CSS e JavaScript, e é o que some quando
    // o navegador é mandado buscar em https. As pré-buscas de rota do Next
    // (`?_rsc=`) ficam de fora de propósito — elas são canceladas o tempo todo
    // por desenho, e incluí-las tornaria o teste instável sem cobrir mais nada.
    const interessa = (url: string) => url.includes("/_next/static/");

    page.on("requestfailed", (req) => {
      if (interessa(req.url())) falhas.push(`${req.url()} — ${req.failure()?.errorText}`);
    });
    page.on("response", (res) => {
      if (interessa(res.url()) && res.status() >= 400) {
        falhas.push(`${res.url()} — HTTP ${res.status()}`);
      }
    });

    await page.goto("/monitor");
    await page.waitForLoadState("load");

    expect(falhas).toEqual([]);
  });
});
