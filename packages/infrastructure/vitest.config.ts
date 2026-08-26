import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/**/*.spec.ts"],
    globalSetup: ["./test/global-setup.ts"],
    // Os testes de integração compartilham um banco: rodar em paralelo geraria
    // interferência entre suítes, não falhas reais.
    fileParallelism: false,
    testTimeout: 20_000,
  },
});
