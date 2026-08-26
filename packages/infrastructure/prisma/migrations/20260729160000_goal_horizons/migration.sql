-- Metas semanal e de 90 dias.
--
-- O painel acompanha quatro horizontes ao mesmo tempo — dia, semana, mês e 90
-- dias — porque cada um responde uma pergunta diferente: se hoje rendeu, se a
-- semana está no ritmo, se o mês fecha, e se o trimestre vai chegar onde
-- precisa. Só os dois do meio existiam.
--
-- `period` continua sendo o primeiro dia do período: segunda-feira para
-- `WEEKLY`, primeiro dia da janela para `QUARTERLY`.

ALTER TYPE "GoalType" ADD VALUE IF NOT EXISTS 'WEEKLY';
ALTER TYPE "GoalType" ADD VALUE IF NOT EXISTS 'QUARTERLY';
