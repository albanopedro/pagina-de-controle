import type { z } from "zod";

export class EnvValidationError extends Error {
  constructor(readonly issues: string[]) {
    super(`Variáveis de ambiente inválidas:\n${issues.map((i) => `  - ${i}`).join("\n")}`);
    this.name = "EnvValidationError";
  }
}

/**
 * Valida o ambiente e falha o boot em vez de deixar a aplicação subir quebrada.
 * Um erro aqui é sempre preferível a um `undefined` chegando numa query.
 */
export function parseEnv<TSchema extends z.ZodType>(
  schema: TSchema,
  source: Record<string, string | undefined> = process.env,
): z.infer<TSchema> {
  const result = schema.safeParse(source);

  if (!result.success) {
    throw new EnvValidationError(
      result.error.issues.map((issue) => `${issue.path.join(".") || "(raiz)"}: ${issue.message}`),
    );
  }

  return result.data;
}
