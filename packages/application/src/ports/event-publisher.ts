import type { RealtimeEventType } from "@sld/contracts/realtime";

export type PublishedEvent = {
  type: RealtimeEventType;
  companyId: string;
  payload: unknown;
};

/**
 * Publica um evento para todas as réplicas do gateway de tempo real.
 *
 * Um publish por empresa, não por cliente conectado: 50 TVs da mesma empresa
 * recebem o mesmo broadcast.
 */
export interface EventPublisher {
  publish(event: PublishedEvent): Promise<void>;
}
