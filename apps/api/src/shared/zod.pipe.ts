import { Body, Query, BadRequestException, Injectable, type PipeTransform } from "@nestjs/common";
import type { ZodType } from "zod";

/**
 * Validação de entrada com Zod na fronteira HTTP.
 *
 * O erro devolve o caminho e a mensagem de cada campo — quem integra descobre o
 * que está errado sem abrir o código.
 */
@Injectable()
export class ZodValidationPipe<T> implements PipeTransform {
  constructor(private readonly schema: ZodType<T>) {}

  transform(value: unknown): T {
    const result = this.schema.safeParse(value);

    if (!result.success) {
      throw new BadRequestException({
        message: "Requisição inválida",
        issues: result.error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      });
    }

    return result.data;
  }
}

/** `@ZodBody(schema)` valida e tipa o corpo em uma linha. */
export const ZodBody = <T>(schema: ZodType<T>) => Body(new ZodValidationPipe(schema));

/**
 * `@ZodQuery(schema)` valida e tipa a query string.
 *
 * Query string chega sempre como texto; os schemas usam `coerce` para converter
 * página e tamanho em número antes de validar os limites.
 */
export const ZodQuery = <T>(schema: ZodType<T>) => Query(new ZodValidationPipe(schema));
