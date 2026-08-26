import { parseEnv, webClientEnvSchema } from "@sld/contracts/env";

/**
 * O Next só substitui `process.env.NEXT_PUBLIC_*` quando a referência é literal —
 * daí o objeto explícito em vez de repassar `process.env`.
 */
export const clientEnv = parseEnv(webClientEnvSchema, {
  NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL,
  NEXT_PUBLIC_SOCKET_URL: process.env.NEXT_PUBLIC_SOCKET_URL,
});
