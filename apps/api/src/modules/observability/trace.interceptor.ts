import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from "@nestjs/common";
import { currentTraceId, runWithTrace } from "@sld/infrastructure";
import type { Request, Response } from "express";
import { defaultIfEmpty, from, lastValueFrom, type Observable } from "rxjs";

/** Cabeçalhos que um proxy ou cliente pode já ter definido. */
const INCOMING = ["x-request-id", "x-correlation-id", "x-trace-id"] as const;

/**
 * Abre um contexto de rastreio por requisição.
 *
 * Reaproveita o identificador que vier de fora quando existir: atrás de um
 * proxy ou de outro serviço, gerar um novo quebraria a corrente justamente onde
 * ela precisa continuar.
 */
@Injectable()
export class TraceInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const http = context.switchToHttp();
    const request = http.getRequest<Request>();

    const inherited = INCOMING.map((name) => request.headers[name])
      .flat()
      .find((value): value is string => typeof value === "string" && value.length > 0);

    const source = request.path.startsWith("/webhooks") ? "webhook" : "http";

    // Observable é lazy: inscrever-se aqui dentro mantém o handler inteiro
    // dentro do contexto. Devolver o Observable cru faria o Nest se inscrever
    // depois, já fora dele.
    return from(
      runWithTrace({ ...(inherited ? { traceId: inherited } : {}), source }, async () => {
        const traceId = currentTraceId();

        // Devolver o identificador permite ao cliente citá-lo ao relatar um
        // problema, e liga o log do navegador ao do servidor.
        if (traceId) http.getResponse<Response>().setHeader("x-trace-id", traceId);

        return lastValueFrom(next.handle().pipe(defaultIfEmpty(undefined)));
      }),
    );
  }
}
