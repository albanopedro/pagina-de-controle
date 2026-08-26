/**
 * Um evento é publicado por empresa, nunca por cliente conectado.
 * 50 TVs da mesma empresa recebem o mesmo broadcast — 1 publish, N entregas.
 */
export const companyRoom = (companyId: string): string => `company:${companyId}`;

/** Canal Redis Pub/Sub usado pelos workers para alcançar todas as réplicas do gateway. */
export const companyChannel = (companyId: string): string => `realtime:company:${companyId}`;
