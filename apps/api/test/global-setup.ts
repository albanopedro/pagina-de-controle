import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { loadRootEnv } from "@sld/contracts/node";

/**
 * Testes da API usam o banco de teste, nunca o de desenvolvimento — eles criam
 * e revogam tokens, e sujar o banco de quem está trabalhando seria inaceitável.
 */
export function setup(): void {
  loadRootEnv();

  // Banco próprio da API: o turbo roda as suítes dos pacotes em paralelo, e
  // compartilhar banco com a infraestrutura fazia um `deleteMany` de uma apagar
  // as linhas da outra no meio da execução.
  //
  // Sem fallback para `TEST_DATABASE_URL`: cair nele reintroduzia exatamente o
  // problema descrito acima, e de forma intermitente — as duas suítes passavam
  // quando rodadas isoladas e falhavam juntas, que é o pior formato possível
  // para investigar. Faltar a variável precisa doer na hora.
  const testUrl = process.env["TEST_API_DATABASE_URL"];
  if (!testUrl) {
    throw new Error(
      "TEST_API_DATABASE_URL não definida. A suíte da API precisa de um banco só dela — " +
        "compartilhá-lo com a de infraestrutura produz falha intermitente. Veja o README.",
    );
  }

  const infrastructure = join(__dirname, "..", "..", "..", "packages", "infrastructure");
  // O shim de `node_modules/.bin` tem nome diferente por plataforma: no Windows
  // quem é executável é `prisma.CMD`, enquanto o arquivo sem extensão é um
  // script de shell POSIX que o CreateProcess não sabe rodar. Falha com ENOENT
  // antes de executar, e sem saída nenhuma para explicar.
  const ehWindows = process.platform === "win32";
  const prisma = join(infrastructure, "node_modules", ".bin", ehWindows ? "prisma.CMD" : "prisma");

  execFileSync(prisma, ["migrate", "deploy"], {
    cwd: infrastructure,
    env: { ...process.env, DATABASE_URL: testUrl },
    stdio: "pipe",
    // Desde o Node 18.20, gerar um `.CMD` sem shell lança EINVAL (correção da
    // CVE-2024-27980). Só no Windows: no POSIX seria metacaractere à toa.
    shell: ehWindows,
  });
}
