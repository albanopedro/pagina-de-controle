import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { loadRootEnv } from "@sld/contracts/node";

/**
 * Aplica as migrations no banco de teste antes da suíte.
 *
 * Banco separado por design: apontar os testes para o banco de desenvolvimento
 * significaria apagar dados reais de quem está trabalhando.
 */
export function setup(): void {
  loadRootEnv();

  const testUrl = process.env["TEST_DATABASE_URL"];
  if (!testUrl) {
    throw new Error(
      "TEST_DATABASE_URL não definida. Os testes de integração precisam de um banco próprio — " +
        "veja a seção de testes no README.",
    );
  }

  const packageRoot = join(__dirname, "..");
  const ehWindows = process.platform === "win32";
  // Binário direto, sem passar por `pnpm exec`: uma camada a menos de processo
  // evita que sinais do orquestrador (turbo) interrompam a migration.
  //
  // O nome do shim muda por plataforma. No Windows quem é executável é
  // `prisma.CMD`; o arquivo sem extensão é um script de shell POSIX, que o
  // CreateProcess não sabe executar. O sintoma é traiçoeiro: o `execFileSync`
  // falha com ENOENT **antes** de rodar, e stdout e stderr chegam vazios — o
  // `catch` abaixo monta então uma mensagem sem causa nenhuma dentro.
  const prisma = join(packageRoot, "node_modules", ".bin", ehWindows ? "prisma.CMD" : "prisma");

  try {
    execFileSync(prisma, ["migrate", "deploy"], {
      cwd: packageRoot,
      env: { ...process.env, DATABASE_URL: testUrl },
      stdio: "pipe",
      // Desde o Node 18.20, gerar um `.CMD` sem shell lança EINVAL — é a
      // correção da CVE-2024-27980. Só no Windows: no POSIX, `shell: true`
      // reintroduziria interpretação de metacaracteres sem necessidade.
      shell: ehWindows,
    });
  } catch (error) {
    const stderr = (error as { stderr?: Buffer }).stderr?.toString() ?? "";
    const stdout = (error as { stdout?: Buffer }).stdout?.toString() ?? "";
    // `code` entra na mensagem porque a falha mais provável no Windows (shim
    // errado) não produz saída nenhuma, e sem ele o erro fica mudo.
    const code = (error as { code?: string }).code ?? "";
    throw new Error(`Falha ao migrar o banco de teste (${code}):\n${stdout}\n${stderr}`);
  }
}
