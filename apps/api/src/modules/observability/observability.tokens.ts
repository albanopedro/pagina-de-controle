/**
 * Token em arquivo próprio para quebrar o ciclo.
 *
 * Declarado no módulo, o controller precisaria importar do módulo que já o
 * importa — e o token chegaria `undefined` na avaliação do decorator, com o
 * Nest reclamando de dependência que "não existe".
 */
export const SERVICE_METRICS = "SERVICE_METRICS";
