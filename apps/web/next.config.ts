import { resolve } from "node:path";
import type { NextConfig } from "next";

// O `.env` vive na raiz do monorepo e chega aqui pelo link criado em `pnpm setup`
// (apps/web/.env → ../../.env), que é como o Next espera encontrá-lo.
const monorepoRoot = resolve(process.cwd(), "..", "..");

const nextConfig: NextConfig = {
  /**
   * Diretórios separados para `dev` e `build`.
   *
   * Os dois compartilhavam `.next`, então rodar `pnpm build` com o servidor de
   * desenvolvimento no ar sobrescrevia os chunks em uso e derrubava a página com
   * "Cannot find module ./vendor-chunks/...". Separar elimina a colisão.
   */
  distDir: process.env.NODE_ENV === "development" ? ".next-dev" : ".next",
  // Necessário para a imagem Docker enxuta (copia só o runtime resolvido).
  output: "standalone",
  outputFileTracingRoot: monorepoRoot,
  reactStrictMode: true,
  poweredByHeader: false,
  typedRoutes: true,
  // Lint é etapa própria do pipeline (`pnpm lint`), não do build.
  eslint: { ignoreDuringBuilds: true },
};

export default nextConfig;
