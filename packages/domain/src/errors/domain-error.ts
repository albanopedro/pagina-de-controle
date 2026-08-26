/**
 * Raiz de todo erro previsível de negócio.
 *
 * Erros de domínio carregam um `code` estável — a camada de apresentação mapeia
 * código para status HTTP e mensagem traduzida, sem inspecionar texto de exceção.
 */
export abstract class DomainError extends Error {
  abstract readonly code: string;

  constructor(
    message: string,
    readonly context?: Readonly<Record<string, unknown>>,
  ) {
    super(message);
    this.name = new.target.name;
    Error.captureStackTrace?.(this, new.target);
  }
}

/** Violação de invariante ao construir uma entidade ou value object. */
export class InvariantViolationError extends DomainError {
  readonly code = "DOMAIN.INVARIANT_VIOLATION";
}
