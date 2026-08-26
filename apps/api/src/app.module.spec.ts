import "reflect-metadata";
import { Test } from "@nestjs/testing";
import { loadRootEnv } from "@sld/contracts/node";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AppModule } from "./app.module";
import { HealthController } from "./modules/health/health.controller";

/**
 * Prova que o grafo de dependências do Nest resolve por inteiro.
 *
 * Existe por causa de um bug real: um `--fix` do ESLint converteu injeções em
 * `import type`, o que apaga a metadata de decorator. O projeto compilava, os
 * tipos passavam, e a API só quebrava no boot. Este teste falha ali.
 */
describe("AppModule", () => {
  let context: Awaited<ReturnType<ReturnType<typeof Test.createTestingModule>["compile"]>>;

  beforeAll(async () => {
    loadRootEnv();
    context = await Test.createTestingModule({ imports: [AppModule] }).compile();
    await context.init();
  });

  afterAll(async () => {
    await context?.close();
  });

  it("resolve todas as dependências", () => {
    expect(context.get(HealthController)).toBeInstanceOf(HealthController);
  });

  it("readiness enxerga o Postgres", async () => {
    const controller = context.get(HealthController);
    const response = { status: () => undefined } as unknown as Parameters<
      HealthController["ready"]
    >[0];

    const result = await controller.ready(response);

    expect(result.checks["postgres"]).toBe("ok");
  });
});
