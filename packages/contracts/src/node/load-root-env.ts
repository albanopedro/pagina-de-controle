import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

/**
 * O monorepo mantém um único `.env` na raiz — cada app o encontra subindo a árvore.
 *
 * Em produção (Docker, Railway) não existe arquivo: o ambiente já vem injetado
 * pelo orquestrador, e não achar nada aqui é o comportamento esperado.
 */
export function loadRootEnv(startDir: string = process.cwd()): void {
  let dir = resolve(startDir);

  for (;;) {
    const candidate = join(dir, ".env");
    if (existsSync(candidate)) {
      process.loadEnvFile(candidate);
      return;
    }

    const parent = dirname(dir);
    if (parent === dir) return;
    dir = parent;
  }
}
