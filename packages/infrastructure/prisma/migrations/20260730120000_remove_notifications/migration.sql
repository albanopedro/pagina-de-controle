-- Remove a tabela de notificações.
--
-- Nunca foi usada: nenhum código escrevia nela e nenhum código lia. Não havia
-- rota, tela nem consulta — só o modelo, o enum e as políticas de RLS que a
-- acompanhavam desde a migration inicial. Manter uma tabela assim custa
-- confusão em toda leitura futura do schema, e nada mais.
--
-- Não há dado a preservar: a tabela está vazia em qualquer instalação, porque
-- nunca existiu caminho de escrita. Se um dia o produto ganhar notificações de
-- verdade, o modelo volta com o formato que a tela precisar — e não com este,
-- que foi desenhado antes de existir leitor.

DROP TABLE IF EXISTS "notifications" CASCADE;
DROP TYPE IF EXISTS "NotificationType";
