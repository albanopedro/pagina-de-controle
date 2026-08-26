import { z } from "zod";

/**
 * Nomes dos eventos trafegados via Socket.IO.
 *
 * Os payloads concretos são definidos na Fase 3.6, junto com o gateway, quando as
 * entidades de domínio já existirem. Aqui ficam apenas o vocabulário e o envelope —
 * o que web e api precisam concordar desde já.
 */
export const REALTIME_EVENT = {
  OrderCreated: "order.created",
  OrderUpdated: "order.updated",
  MetricsTick: "metrics.tick",
  GoalReached: "goal.reached",
  StockDepleted: "stock.depleted",
  ConnectionError: "connection.error",
} as const;

export type RealtimeEventType = (typeof REALTIME_EVENT)[keyof typeof REALTIME_EVENT];

export const realtimeEventTypeSchema = z.enum(
  Object.values(REALTIME_EVENT) as [RealtimeEventType, ...RealtimeEventType[]],
);

/**
 * Envelope comum a todo evento.
 *
 * `version` permite evoluir o formato sem derrubar TVs rodando build antiga: o
 * cliente ignora versões que não conhece e espera o próximo `metrics.tick`.
 */
export const realtimeEnvelopeSchema = z.object({
  id: z.uuid(),
  type: realtimeEventTypeSchema,
  version: z.literal(1),
  companyId: z.string().min(1),
  occurredAt: z.iso.datetime(),
});

export type RealtimeEnvelope = z.infer<typeof realtimeEnvelopeSchema>;

export type RealtimeEvent<TPayload = unknown> = RealtimeEnvelope & {
  payload: TPayload;
};
