import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";

export type TraceContext = {
  /** Correlaciona tudo que decorre de uma mesma entrada no sistema. */
  traceId: string;
  /** De onde veio: `webhook`, `http`, `job`, `cron`. */
  source: string;
};

const storage = new AsyncLocalStorage<TraceContext>();

/**
 * Identificador que atravessa a requisição, a fila e o worker.
 *
 * Uma venda entra por um webhook, vira job, é processada em outro processo e
 * termina num evento de socket. Sem um identificador comum, responder "por que
 * esta venda não apareceu" exige cruzar horários entre três logs — que é o tipo
 * de investigação que ninguém faz às duas da manhã.
 *
 * Vive em `AsyncLocalStorage` pelo mesmo motivo do contexto de empresa: obrigar
 * cada função a repassar o identificador garantiria que alguém esquecesse.
 */
export function runWithTrace<T>(context: Partial<TraceContext>, fn: () => T): T {
  return storage.run(
    { traceId: context.traceId ?? randomUUID(), source: context.source ?? "desconhecido" },
    fn,
  );
}

export function currentTrace(): TraceContext | undefined {
  return storage.getStore();
}

export function currentTraceId(): string | undefined {
  return storage.getStore()?.traceId;
}
