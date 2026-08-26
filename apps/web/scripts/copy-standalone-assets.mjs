import { cp, readdir, readlink, rm, rmdir, unlink } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Deixa a saída `standalone` do Next realmente executável.
 *
 * `output: "standalone"` gera `server.js` com as dependências resolvidas, mas
 * **não** copia `.next/static` nem `public` para dentro dela — é responsabilidade
 * de quem empacota. O sintoma de esquecer é cruel: o servidor sobe, o HTML
 * renderiza, e nenhum JavaScript carrega. A página fica visualmente perfeita e
 * completamente morta.
 *
 * Isso já custou caro nesta base: o `start` rodava o servidor standalone sem a
 * cópia, e a conclusão natural de quem testou foi que a página estava quebrada.
 * O Dockerfile e o workflow de CI faziam a cópia cada um por conta própria; o
 * script local, não. Três lugares precisando da mesma informação, e só dois
 * tendo — então o build passa a produzir uma saída completa, e nenhum dos três
 * precisa lembrar.
 */

/**
 * `fileURLToPath`, e não `.pathname`.
 *
 * O `.pathname` de um `file://` é o caminho da **URL**, não do sistema de
 * arquivos. No Windows ele vem como `/C:/codes/...` — com uma barra antes da
 * letra do drive —, que não é caminho válido: o `existsSync` abaixo devolvia
 * falso com o diretório ali do lado, e o build morria dizendo que o standalone
 * não existia. E não é só do Windows: em qualquer sistema, um caminho com
 * espaço chega percent-encoded (`%20`) e falha igual.
 */
const ROOT = fileURLToPath(new URL("..", import.meta.url));
const STANDALONE = join(ROOT, ".next", "standalone", "apps", "web");

if (!existsSync(join(STANDALONE, "server.js"))) {
  console.error("standalone não encontrado — `next build` rodou com output: 'standalone'?");
  process.exit(1);
}

for (const [origem, destino] of [
  [join(ROOT, ".next", "static"), join(STANDALONE, ".next", "static")],
  [join(ROOT, "public"), join(STANDALONE, "public")],
]) {
  if (!existsSync(origem)) continue;

  await rm(destino, { recursive: true, force: true });
  await cp(origem, destino, { recursive: true });
}

/**
 * Substitui por cópia real os links que o sistema não consegue seguir.
 *
 * O `next build` reproduz a árvore de links do pnpm dentro do standalone. No
 * Windows, parte deles nasce com o tipo errado — link de **arquivo** apontando
 * para **diretório**, e o Windows trata os dois como coisas distintas. O alvo
 * existe, o `lstat` funciona, mas `stat`, `readdir` e `realpath` devolvem
 * EPERM, então o Node não resolve o módulo.
 *
 * O sintoma não aponta para a causa: o servidor sobe, morre em
 * `EPERM: stat ...styled-jsx`, e o supervisor do atalho o reinicia em laço até
 * desistir. Nada na mensagem sugere "link com tipo errado".
 *
 * Cópia real, e não link recriado: junction exige caminho absoluto e quebra se
 * a pasta do projeto mudar de lugar; link simbólico de diretório depende do
 * modo desenvolvedor continuar ligado. A cópia não depende de nada. Aqui custou
 * 10 MB sobre 93 MB — barato pelo que evita.
 *
 * No macOS e no Linux o laço não encontra nada: lá os links funcionam, e o
 * passo é um no-op.
 */
async function repararLinksQuebrados(raiz) {
  const quebrados = [];

  // Duas passagens de propósito: consertar durante a varredura faria o laço
  // descer para dentro das cópias recém-criadas, que são o próprio alvo.
  async function varrer(dir, profundidade) {
    if (profundidade > 8) return;

    let itens;
    try {
      itens = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const item of itens) {
      const caminho = join(dir, item.name);

      if (item.isSymbolicLink()) {
        // `existsSync` segue o link: passar aqui significa que ele está bom.
        if (existsSync(caminho)) continue;

        const alvo = resolve(dir, await readlink(caminho));
        // Alvo inexistente é link pendurado — outro problema, e não cabe a
        // este script inventar conteúdo para ele.
        if (existsSync(alvo)) quebrados.push([caminho, alvo]);
      } else if (item.isDirectory()) {
        await varrer(caminho, profundidade + 1);
      }
    }
  }

  await varrer(raiz, 0);

  for (const [caminho, alvo] of quebrados) {
    // `unlink` e `rmdir`, nunca `rm` recursivo: no Windows um link de diretório
    // sai com rmdir e um de arquivo com unlink, e um recursivo que resolvesse o
    // link apagaria o conteúdo do **alvo** — que é a única cópia que existe.
    try {
      await unlink(caminho);
    } catch {
      await rmdir(caminho);
    }
    await cp(alvo, caminho, { recursive: true });
  }

  return quebrados.length;
}

const consertados = await repararLinksQuebrados(join(ROOT, ".next", "standalone", "node_modules"));
if (consertados > 0) {
  console.log(`standalone: ${consertados} link(s) sem suporte substituído(s) por cópia.`);
}
