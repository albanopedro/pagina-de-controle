/**
 * Token em arquivo próprio para quebrar o ciclo.
 *
 * Declarado no módulo, o interceptor precisaria importar do módulo que já o
 * importa — e o token chegaria `undefined` na avaliação do decorator, com o
 * Nest reclamando de dependência que "não existe".
 */
export const CURRENT_COMPANY = "CURRENT_COMPANY";
