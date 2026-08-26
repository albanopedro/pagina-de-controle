import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

/**
 * Suíte do frontend.
 *
 * Ambiente `node`, sem jsdom e sem biblioteca de render: o que se testa aqui são
 * as funções puras que decidem o que a tela mostra — formatação de dinheiro, de
 * intervalo, e o recorte de canais do monitor. Componente se verifica no
 * navegador, e é o que os testes de ponta a ponta já fazem.
 *
 * Manter assim tem um motivo além da simplicidade: jsdom e `@testing-library`
 * seriam duas árvores de dependência a mais no repositório, e a auditoria de
 * segurança conta cada uma.
 */
export default defineConfig({
  test: {
    include: ["src/**/*.spec.ts"],
    environment: "node",
  },
  resolve: {
    // O mesmo alias do `tsconfig.json` do app: sem ele, `@/lib/...` não resolve
    // fora do build do Next.
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
});
