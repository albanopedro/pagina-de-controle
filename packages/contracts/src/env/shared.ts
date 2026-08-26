import { z } from "zod";

export const nodeEnvSchema = z.enum(["development", "test", "production"]).default("development");

export const logLevelSchema = z
  .enum(["fatal", "error", "warn", "info", "debug", "trace"])
  .default("info");

export const portSchema = z.coerce.number().int().min(1).max(65_535);

/** Chave AES-256: 32 bytes em hexadecimal. Gerar com `openssl rand -hex 32`. */
export const encryptionKeySchema = z
  .string()
  .regex(/^[0-9a-f]{64}$/i, "deve ser hexadecimal de 64 caracteres (32 bytes)");

export const urlSchema = z.url();

export const postgresUrlSchema = z
  .string()
  .refine((value) => value.startsWith("postgres://") || value.startsWith("postgresql://"), {
    message: "deve ser uma URL postgres:// ou postgresql://",
  });

export const redisUrlSchema = z
  .string()
  .refine((value) => value.startsWith("redis://") || value.startsWith("rediss://"), {
    message: "deve ser uma URL redis:// ou rediss://",
  });
