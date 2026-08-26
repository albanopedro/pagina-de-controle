/**
 * Todo caso de uso é uma unidade com uma única entrada, uma única saída e um
 * único motivo para mudar. A assinatura é deliberadamente mínima: quem orquestra
 * (controller, worker, Server Component) não precisa saber nada além disso.
 */
export interface UseCase<TInput, TOutput> {
  execute(input: TInput): Promise<TOutput>;
}
