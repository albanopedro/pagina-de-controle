import "server-only";
import { parseEnv, webServerEnvSchema, type WebServerEnv } from "@sld/contracts/env";

let cached: WebServerEnv | undefined;

/**
 * Lazy de propósito: validar no topo do módulo faria o `next build` exigir um
 * ambiente completo só para compilar. Aqui a validação acontece na primeira
 * requisição que realmente precisa do valor.
 */
export function getServerEnv(): WebServerEnv {
  cached ??= parseEnv(webServerEnvSchema);
  return cached;
}
