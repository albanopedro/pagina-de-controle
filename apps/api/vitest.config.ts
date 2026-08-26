import { defineConfig } from "vitest/config";

export default defineConfig({
  // Decorators e `emitDecoratorMetadata` vêm do tsconfig do app — sem eles o
  // Nest não resolve os construtores e a suíte inteira falha.
  test: {
    include: ["src/**/*.spec.ts"],
    globalSetup: ["./test/global-setup.ts"],
    setupFiles: ["./test/setup.ts"],
    fileParallelism: false,
    testTimeout: 20_000,
  },
});
