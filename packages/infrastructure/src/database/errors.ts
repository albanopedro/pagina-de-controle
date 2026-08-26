/**
 * Erros compartilhados entre repositórios.
 *
 * `MissingCompanyContextError` morava dentro do repositório de pedidos, e o de
 * produtos o importava de lá — acoplando dois adapters sem relação por um
 * detalhe que é de ambos.
 */
export class MissingCompanyContextError extends Error {
  constructor(operation = "Operação") {
    super(`${operation} fora de contexto de empresa`);
    this.name = "MissingCompanyContextError";
  }
}
