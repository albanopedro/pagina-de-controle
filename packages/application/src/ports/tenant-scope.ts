/**
 * Abre o contexto de empresa para um trecho de execução.
 *
 * Existe como porta porque a ingestão **começa sem empresa**: um webhook chega
 * identificando apenas a conta do marketplace, e a empresa só é conhecida depois
 * de resolver a conexão. É o caso de uso que faz essa descoberta, então é ele
 * que precisa abrir o escopo — sem, para isso, conhecer `AsyncLocalStorage`,
 * Prisma ou qualquer detalhe de infraestrutura.
 */
export interface TenantScope {
  runFor<T>(companyId: string, fn: () => Promise<T>): Promise<T>;
}
