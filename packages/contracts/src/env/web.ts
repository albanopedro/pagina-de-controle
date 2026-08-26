import { z } from "zod";
import { nodeEnvSchema, postgresUrlSchema, urlSchema } from "./shared";

/** Ambiente disponível apenas no servidor do Next.js. Nunca chega ao browser. */
export const webServerEnvSchema = z.object({
  NODE_ENV: nodeEnvSchema,
  APP_URL: urlSchema,
  /** URL interna da API — no Docker aponta para o serviço, não para localhost. */
  API_INTERNAL_URL: urlSchema,

  DATABASE_URL: postgresUrlSchema,
});

/**
 * Ambiente embarcado no bundle do browser.
 * Tudo aqui é público por definição: jamais colocar segredo neste schema.
 */
export const webClientEnvSchema = z.object({
  NEXT_PUBLIC_API_URL: urlSchema,
  NEXT_PUBLIC_SOCKET_URL: urlSchema,
});

export type WebServerEnv = z.infer<typeof webServerEnvSchema>;
export type WebClientEnv = z.infer<typeof webClientEnvSchema>;
