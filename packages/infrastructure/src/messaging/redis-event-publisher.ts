import type { EventPublisher, PublishedEvent } from "@sld/application";
import { companyChannel, type RealtimeEnvelope } from "@sld/contracts/realtime";
import { randomUUID } from "node:crypto";
import type { Redis } from "../cache/redis-client";

/**
 * Publica eventos por Redis Pub/Sub.
 *
 * O worker que ingeriu a venda não sabe — nem precisa saber — em qual réplica do
 * gateway a TV daquela empresa está conectada. Publica no canal da empresa e
 * todas as réplicas entregam para as suas próprias conexões.
 */
export class RedisEventPublisher implements EventPublisher {
  constructor(private readonly redis: Redis) {}

  async publish({ type, companyId, payload }: PublishedEvent): Promise<void> {
    const envelope: RealtimeEnvelope = {
      id: randomUUID(),
      type,
      version: 1,
      companyId,
      occurredAt: new Date().toISOString(),
    };

    await this.redis.publish(companyChannel(companyId), JSON.stringify({ ...envelope, payload }));
  }
}
