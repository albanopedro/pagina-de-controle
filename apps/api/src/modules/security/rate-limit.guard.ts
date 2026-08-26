import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { RedisRateLimiter, type CurrentCompany } from "@sld/infrastructure";
import type { Request, Response } from "express";
import { CURRENT_COMPANY } from "../tenant/tenant.tokens";
import { RATE_LIMIT, type RateLimitOptions } from "./rate-limit.decorator";

/** Padrão de rota: generoso para uso humano, apertado para laço. */
const DEFAULT: RateLimitOptions = { limit: 300, windowSeconds: 60, scope: "ip" };

export const RATE_LIMITER = "RATE_LIMITER";

/**
 * Limite de requisições, global.
 *
 * O recorte padrão é por origem. Existe também o recorte por empresa, escolhido
 * na rota com `scope: "tenant"`, para o caso de mais de uma empresa dividir a
 * instalação e uma delas consumir a capacidade das outras — o vizinho
 * barulhento. Com uma empresa só, esse recorte colapsa numa constante e não
 * contém nada, por isso o padrão é o IP; o `scope: "tenant"` fica disponível
 * para quem precisar, e é honrado de verdade pelo guard.
 *
 * `CURRENT_COMPANY` resolve do banco, então o guard enxerga a empresa mesmo
 * sem depender de sessão. Rota pública cai no recorte por IP, que é o que
 * existe antes de haver empresa.
 */
@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(RATE_LIMITER) private readonly limiter: RedisRateLimiter,
    @Inject(CURRENT_COMPANY) private readonly company: CurrentCompany,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    const configured = this.reflector.getAllAndOverride<RateLimitOptions | null>(
      RATE_LIMIT,
      targets,
    );

    // `null` explícito desliga o limite; `undefined` cai no padrão.
    if (configured === null) return true;

    const options = configured ?? DEFAULT;
    const http = context.switchToHttp();
    const request = http.getRequest<Request>();

    const key = await this.keyFor(options, request);
    const verdict = await this.limiter.consume(key, options.limit, options.windowSeconds);

    const response = http.getResponse<Response>();
    response.setHeader("RateLimit-Limit", verdict.limit);
    response.setHeader("RateLimit-Remaining", verdict.remaining);
    response.setHeader("RateLimit-Reset", verdict.resetSeconds);

    if (!verdict.allowed) {
      // `Retry-After` transforma um 429 opaco em algo que um cliente consegue
      // respeitar sem adivinhar.
      response.setHeader("Retry-After", verdict.resetSeconds);
      throw new HttpException(
        "Muitas requisições. Tente de novo em instantes.",
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    return true;
  }

  /**
   * A cota é por origem e rota, ou por empresa e rota quando a rota pedir.
   *
   * `scope: "tenant"` recorta na empresa da instalação, não por usuário — não
   * há sessões, e o que existe de granularidade é a própria empresa. Já o
   * recorte por IP contém um laço acidental ou um cliente travado repetindo a
   * mesma chamada, e é o padrão.
   */
  private async keyFor(options: RateLimitOptions, request: Request): Promise<string> {
    const route = `${request.method}:${request.route?.path ?? request.path}`;

    if (options.scope === "tenant") {
      return `tenant:${await this.company.id()}:${route}`;
    }

    // `req.ip` respeita `trust proxy`, então atrás de um balanceador o limite
    // recai sobre o cliente e não sobre o proxy — que somaria todo mundo.
    return `ip:${request.ip ?? "desconhecido"}:${route}`;
  }
}
