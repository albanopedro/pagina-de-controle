import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { GLOBAL_MODELS, TENANT_MODELS } from "./tenant-models";

/**
 * Guarda contra deriva: um modelo novo com `companyId` que ninguém lembrou de
 * registrar sairia do recorte de empresa em silêncio — que é exatamente o tipo
 * de vazamento que a extensão existe para impedir.
 */
describe("catálogo de modelos multiempresa", () => {
  const schema = readFileSync(join(__dirname, "../../../prisma/schema.prisma"), "utf8");

  const modelsInSchema = [...schema.matchAll(/^model\s+(\w+)\s*\{([\s\S]*?)^\}/gm)].map(
    ([, name, body]) => ({ name: name ?? "", body: body ?? "" }),
  );

  const withCompanyId = modelsInSchema
    .filter(({ body }) => /^\s*companyId\s/m.test(body))
    .map(({ name }) => name);

  it("encontra os modelos no schema", () => {
    expect(modelsInSchema.length).toBeGreaterThan(10);
  });

  it("todo modelo com companyId está registrado como multiempresa", () => {
    expect([...withCompanyId].sort()).toEqual([...TENANT_MODELS].sort());
  });

  it("nenhum modelo global carrega companyId", () => {
    for (const name of GLOBAL_MODELS) {
      expect(withCompanyId).not.toContain(name);
    }
  });

  it("todo modelo do schema está classificado em exatamente um dos dois grupos", () => {
    for (const { name } of modelsInSchema) {
      expect(TENANT_MODELS.has(name) !== GLOBAL_MODELS.has(name)).toBe(true);
    }
  });
});
