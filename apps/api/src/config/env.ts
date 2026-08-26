import { apiEnvSchema, parseEnv, type ApiEnv } from "@sld/contracts/env";

/** Token de injeção do ambiente validado. */
export const API_ENV = "API_ENV";

export type { ApiEnv };

let cached: ApiEnv | undefined;

/**
 * Memoizado para que o `bootstrap` possa validar antes de subir o Nest — assim
 * uma variável errada vira uma mensagem legível em vez de um stack trace de DI.
 */
export function loadApiEnv(): ApiEnv {
  cached ??= parseEnv(apiEnvSchema);
  return cached;
}
