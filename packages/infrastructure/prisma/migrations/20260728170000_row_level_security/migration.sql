-- Row Level Security: segunda camada do recorte multiempresa.
--
-- A extensão do Prisma já filtra toda operação de modelo, mas SQL cru escapa
-- dela — e `$queryRaw` é justamente o caminho usado quando alguém precisa de
-- algo que o ORM não expressa. Sem esta camada, um único raw mal escrito vaza
-- dado entre empresas sem nada para segurar.
--
-- A política é **fail-closed**: sem nenhuma das duas variáveis definidas, a
-- consulta não enxerga linha alguma. Esquecer de abrir contexto passa a produzir
-- resultado vazio e visível, em vez de um vazamento silencioso.
--
--   app.current_company  → recorte de uma empresa
--   app.bypass_rls='on'  → operação legitimamente global (webhook, auth, job)
--
-- FORCE é necessário porque o dono da tabela ignora RLS por padrão, e a
-- aplicação conecta com o mesmo papel que rodou as migrations.

ALTER TABLE "memberships" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "memberships" FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON "memberships"
  USING (
    current_setting('app.bypass_rls', true) = 'on'
    OR "companyId" = current_setting('app.current_company', true)
  )
  WITH CHECK (
    current_setting('app.bypass_rls', true) = 'on'
    OR "companyId" = current_setting('app.current_company', true)
  );

ALTER TABLE "invitations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "invitations" FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON "invitations"
  USING (
    current_setting('app.bypass_rls', true) = 'on'
    OR "companyId" = current_setting('app.current_company', true)
  )
  WITH CHECK (
    current_setting('app.bypass_rls', true) = 'on'
    OR "companyId" = current_setting('app.current_company', true)
  );

ALTER TABLE "display_tokens" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "display_tokens" FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON "display_tokens"
  USING (
    current_setting('app.bypass_rls', true) = 'on'
    OR "companyId" = current_setting('app.current_company', true)
  )
  WITH CHECK (
    current_setting('app.bypass_rls', true) = 'on'
    OR "companyId" = current_setting('app.current_company', true)
  );

ALTER TABLE "marketplace_connections" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "marketplace_connections" FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON "marketplace_connections"
  USING (
    current_setting('app.bypass_rls', true) = 'on'
    OR "companyId" = current_setting('app.current_company', true)
  )
  WITH CHECK (
    current_setting('app.bypass_rls', true) = 'on'
    OR "companyId" = current_setting('app.current_company', true)
  );

ALTER TABLE "marketplace_credentials" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "marketplace_credentials" FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON "marketplace_credentials"
  USING (
    current_setting('app.bypass_rls', true) = 'on'
    OR "companyId" = current_setting('app.current_company', true)
  )
  WITH CHECK (
    current_setting('app.bypass_rls', true) = 'on'
    OR "companyId" = current_setting('app.current_company', true)
  );

ALTER TABLE "customers" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "customers" FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON "customers"
  USING (
    current_setting('app.bypass_rls', true) = 'on'
    OR "companyId" = current_setting('app.current_company', true)
  )
  WITH CHECK (
    current_setting('app.bypass_rls', true) = 'on'
    OR "companyId" = current_setting('app.current_company', true)
  );

ALTER TABLE "products" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "products" FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON "products"
  USING (
    current_setting('app.bypass_rls', true) = 'on'
    OR "companyId" = current_setting('app.current_company', true)
  )
  WITH CHECK (
    current_setting('app.bypass_rls', true) = 'on'
    OR "companyId" = current_setting('app.current_company', true)
  );

ALTER TABLE "orders" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "orders" FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON "orders"
  USING (
    current_setting('app.bypass_rls', true) = 'on'
    OR "companyId" = current_setting('app.current_company', true)
  )
  WITH CHECK (
    current_setting('app.bypass_rls', true) = 'on'
    OR "companyId" = current_setting('app.current_company', true)
  );

ALTER TABLE "order_items" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "order_items" FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON "order_items"
  USING (
    current_setting('app.bypass_rls', true) = 'on'
    OR "companyId" = current_setting('app.current_company', true)
  )
  WITH CHECK (
    current_setting('app.bypass_rls', true) = 'on'
    OR "companyId" = current_setting('app.current_company', true)
  );

ALTER TABLE "goals" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "goals" FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON "goals"
  USING (
    current_setting('app.bypass_rls', true) = 'on'
    OR "companyId" = current_setting('app.current_company', true)
  )
  WITH CHECK (
    current_setting('app.bypass_rls', true) = 'on'
    OR "companyId" = current_setting('app.current_company', true)
  );

ALTER TABLE "metric_snapshots" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "metric_snapshots" FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON "metric_snapshots"
  USING (
    current_setting('app.bypass_rls', true) = 'on'
    OR "companyId" = current_setting('app.current_company', true)
  )
  WITH CHECK (
    current_setting('app.bypass_rls', true) = 'on'
    OR "companyId" = current_setting('app.current_company', true)
  );

ALTER TABLE "webhook_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "webhook_events" FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON "webhook_events"
  USING (
    current_setting('app.bypass_rls', true) = 'on'
    OR "companyId" = current_setting('app.current_company', true)
  )
  WITH CHECK (
    current_setting('app.bypass_rls', true) = 'on'
    OR "companyId" = current_setting('app.current_company', true)
  );

ALTER TABLE "notifications" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "notifications" FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON "notifications"
  USING (
    current_setting('app.bypass_rls', true) = 'on'
    OR "companyId" = current_setting('app.current_company', true)
  )
  WITH CHECK (
    current_setting('app.bypass_rls', true) = 'on'
    OR "companyId" = current_setting('app.current_company', true)
  );

ALTER TABLE "audit_logs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "audit_logs" FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON "audit_logs"
  USING (
    current_setting('app.bypass_rls', true) = 'on'
    OR "companyId" = current_setting('app.current_company', true)
  )
  WITH CHECK (
    current_setting('app.bypass_rls', true) = 'on'
    OR "companyId" = current_setting('app.current_company', true)
  );
