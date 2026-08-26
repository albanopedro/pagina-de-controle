-- Remove a autenticação de usuários do dashboard.
--
-- O produto passa a rodar para um operador só, numa rede local: não há login,
-- cadastro, sessão, papel nem convite. O que sai daqui é exatamente isso — e
-- nada além disso.
--
-- O que **permanece**, de propósito:
--
--   - `companies` e a coluna `companyId` em toda tabela de negócio. Ela não é
--     login: é a chave que particiona pedidos, métricas, metas, as salas do
--     Socket.IO e as políticas de RLS. Arrancá-la exigiria reescrever o
--     pipeline de ingestão e o tempo real sem nenhum ganho.
--   - `marketplace_connections` e `marketplace_credentials`. São a autenticação
--     **com os marketplaces** via OAuth, que continua existindo — é o que
--     permite buscar vendas, pedidos, estoque e anúncios.
--
-- `audit_logs` perde o autor e mantém o resto: numa instalação de um operador
-- só, a pergunta nunca é "quem fez", e sim "o que mudou antes de isto quebrar".

-- O autor sai antes das tabelas para a FK não segurar o DROP.
ALTER TABLE "audit_logs" DROP CONSTRAINT IF EXISTS "audit_logs_actorId_fkey";
ALTER TABLE "audit_logs" DROP COLUMN IF EXISTS "actorId";

-- Campos que só existiam para o plugin de organização do Better Auth.
ALTER TABLE "companies" DROP COLUMN IF EXISTS "logo";
ALTER TABLE "companies" DROP COLUMN IF EXISTS "metadata";

-- As tabelas de autenticação. `CASCADE` porque cada uma carrega FKs para
-- `users` e `companies`, e a ordem de queda deixaria de importar.
DROP TABLE IF EXISTS "display_tokens" CASCADE;
DROP TABLE IF EXISTS "invitations" CASCADE;
DROP TABLE IF EXISTS "memberships" CASCADE;
DROP TABLE IF EXISTS "verifications" CASCADE;
DROP TABLE IF EXISTS "accounts" CASCADE;
DROP TABLE IF EXISTS "sessions" CASCADE;
DROP TABLE IF EXISTS "users" CASCADE;

DROP TYPE IF EXISTS "Role";
