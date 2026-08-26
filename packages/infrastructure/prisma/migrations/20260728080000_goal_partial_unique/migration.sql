-- Metas da empresa (sem marketplace) precisam de índice parcial: em Postgres
-- NULL nunca é igual a NULL, então a restrição composta com coluna anulável
-- aceitaria duas metas idênticas para o mesmo dia.
DROP INDEX IF EXISTS "goals_companyId_type_scope_marketplaceId_period_key";

CREATE UNIQUE INDEX IF NOT EXISTS "goals_company_scope_unique"
  ON "goals" ("companyId", "type", "period")
  WHERE "marketplaceId" IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS "goals_companyId_type_marketplaceId_period_key"
  ON "goals" ("companyId", "type", "marketplaceId", "period")
  WHERE "marketplaceId" IS NOT NULL;
