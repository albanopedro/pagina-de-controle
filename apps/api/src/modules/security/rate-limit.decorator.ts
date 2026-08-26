import { SetMetadata } from "@nestjs/common";

export const RATE_LIMIT = "security:rate-limit";

export type RateLimitScope =
  /** Uma cota por empresa. Para instalações com mais de uma empresa. */
  | "tenant"
  /** Uma cota por endereço de origem. O padrão, sem decorator. */
  | "ip";

export type RateLimitOptions = {
  limit: number;
  windowSeconds: number;
  scope: RateLimitScope;
};

/**
 * Ajusta o limite de uma rota.
 *
 * Sem o decorator vale o padrão por IP. `scope: "tenant"` troca o recorte para
 * a empresa da instalação — útil quando várias dividem a mesma instalação e
 * uma precisa ser contida sem afetar as outras.
 */
export const RateLimit = (options: RateLimitOptions) => SetMetadata(RATE_LIMIT, options);

/** Rota livre de limite. Usado no health check, que o orquestrador chama sem parar. */
export const NoRateLimit = () => SetMetadata(RATE_LIMIT, null);
