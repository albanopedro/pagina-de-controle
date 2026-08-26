import { spawn } from "node:child_process";
import { rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as esperar } from "node:timers/promises";

/**
 * Sobe o compilador em watch e o processo da API.
 *
 * O script original era `nest build --watch & node --watch dist/main.js`. Esse
 * `&` é job em segundo plano do POSIX; no `cmd.exe` do Windows ele é separador
 * sequencial, então o `nest build --watch` — que por definição nunca termina —
 * bloqueava e a API nunca subia. Não dá para resolver por configuração: o turbo
 * executa os scripts de pacote pelo shell do sistema e não honra o
 * `script-shell` do pnpm.
 */

const dist = join(import.meta.dirname, "..", "dist");
const entrada = join(dist, "main.js");

/**
 * A ordem aqui não é estilo, é a diferença entre a API subir e não subir.
 *
 * O `nest-cli.json` tem `deleteOutDir: true`, então o `nest build --watch`
 * apaga `dist/` ao iniciar. Se o `node --watch` já estiver de pé apontando para
 * lá, ele vê o arquivo desaparecer, morre com MODULE_NOT_FOUND e — sem nada
 * resolvido para observar — fica preso em "Waiting for file changes before
 * restarting" **para sempre**, mesmo depois de o nest regravar o arquivo.
 *
 * Apagar aqui antes resolve duas coisas: torna o delete do nest um no-op e faz
 * de `main.js` um sinal confiável de que o build corrente terminou. Sem isso, a
 * espera abaixo passaria de imediato ao encontrar o `dist/` da execução
 * anterior — e cairíamos exatamente no caso acima.
 */
rmSync(dist, { recursive: true, force: true });

// `shell: true` porque `nest` é um shim de node_modules/.bin, e no Windows quem
// é executável é o `.CMD` — spawn direto falha com ENOENT.
const compilador = spawn("nest", ["build", "--watch"], { stdio: "inherit", shell: true });

/** Tamanho do arquivo, ou null se ele ainda não existe. */
function tamanho(caminho) {
  try {
    return statSync(caminho).size;
  } catch {
    return null;
  }
}

const LIMITE_MS = 180_000;
const inicio = Date.now();
let anterior = null;

// Espera o arquivo aparecer **e** parar de crescer: subir em cima de uma
// gravação pela metade dá um SyntaxError que parece erro de código.
for (;;) {
  if (compilador.exitCode !== null) {
    console.error(`\n✗ O compilador encerrou (código ${compilador.exitCode}) antes de gerar dist/main.js.`);
    process.exit(compilador.exitCode ?? 1);
  }
  if (Date.now() - inicio > LIMITE_MS) {
    console.error(`\n✗ dist/main.js não apareceu em ${LIMITE_MS / 1000}s.`);
    console.error("  Rode 'pnpm --filter @sld/api build' para ver o erro do compilador.");
    compilador.kill();
    process.exit(1);
  }

  const atual = tamanho(entrada);
  if (atual !== null && atual === anterior) break;
  anterior = atual;
  await esperar(300);
}

const servidor = spawn(process.execPath, ["--enable-source-maps", "--watch", entrada], {
  stdio: "inherit",
});

const filhos = [compilador, servidor];
let encerrando = false;

/**
 * Derruba os dois juntos. Deixar o compilador órfão é o que faz o `pnpm dev`
 * seguinte encontrar a porta ocupada por um processo que ninguém vê.
 */
function encerrar(codigo) {
  if (encerrando) return;
  encerrando = true;
  for (const filho of filhos) {
    try {
      filho.kill();
    } catch {
      // Já morreu; nada a fazer.
    }
  }
  process.exit(codigo ?? 0);
}

for (const filho of filhos) filho.on("exit", (codigo) => encerrar(codigo ?? 0));
for (const sinal of ["SIGINT", "SIGTERM"]) process.on(sinal, () => encerrar(0));
