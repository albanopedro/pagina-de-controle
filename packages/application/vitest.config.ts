import { defineConfig } from "vitest/config";

export default defineConfig({
  // Só o código-fonte: `dist` pode conter specs compiladas de builds antigos.
  test: { include: ["src/**/*.spec.ts"] },
});
