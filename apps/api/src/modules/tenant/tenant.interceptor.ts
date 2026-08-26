import { CallHandler, ExecutionContext, Inject, Injectable, NestInterceptor } from "@nestjs/common";
import { runInTenantContext, type CurrentCompany } from "@sld/infrastructure";
import type { Request } from "express";
import { defaultIfEmpty, from, lastValueFrom, type Observable } from "rxjs";
import { CURRENT_COMPANY } from "./tenant.tokens";

/**
 * Embrulha a requisição no contexto da empresa da instalação.
 *
 * É o que faz o recorte por empresa acontecer sozinho: a partir daqui, qualquer
 * query do Prisma feita no handler já sai filtrada, e o RLS recebe a
 * configuração que exige — sem o controller precisar passar `companyId` adiante.
 *
 * Antes a empresa vinha da sessão do usuário. Não há sessão: o produto roda
 * para um operador só, e a empresa é resolvida uma vez do banco.
 */
@Injectable()
export class TenantInterceptor implements NestInterceptor {
  constructor(@Inject(CURRENT_COMPANY) private readonly company: CurrentCompany) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<Request>();

    // Observable é lazy: o handler só executa na inscrição. Inscrever-se aqui
    // dentro é o que mantém a execução inteira dentro do contexto — devolver o
    // Observable cru faria o Nest se inscrever depois, já fora dele.
    return from(
      this.company.id().then(async (companyId) =>
        runInTenantContext(
          {
            companyId,
            request: {
              // `req.ip` já respeita `trust proxy`, então atrás de um reverse
              // proxy o endereço registrado é o do cliente, não o do balanceador.
              ...(request.ip ? { ip: request.ip } : {}),
              ...(request.get("user-agent") ? { userAgent: request.get("user-agent") } : {}),
            },
          },
          async () => lastValueFrom(next.handle().pipe(defaultIfEmpty(undefined))),
        ),
      ),
    );
  }
}
