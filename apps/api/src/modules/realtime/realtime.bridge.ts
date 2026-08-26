import { Inject, Injectable, Logger, type OnModuleInit } from "@nestjs/common";
import { realtimeEnvelopeSchema } from "@sld/contracts/realtime";
import type { Redis } from "@sld/infrastructure";
import { REDIS_SUBSCRIBER } from "../redis/redis.module";
import { RealtimeGateway } from "./realtime.gateway";

/** Assina todos os canais de empresa de uma vez. */
const COMPANY_CHANNEL_PATTERN = "realtime:company:*";

/**
 * Ponte entre o Redis Pub/Sub e o gateway.
 *
 * O worker que ingeriu a venda não sabe em qual réplica da API a TV daquela
 * empresa está conectada — publica no canal e cada réplica entrega às suas
 * próprias conexões. É o que permite escalar a API horizontalmente sem que uma
 * venda deixe de aparecer em alguma tela.
 */
@Injectable()
export class RealtimeBridge implements OnModuleInit {
  private readonly logger = new Logger(RealtimeBridge.name);

  constructor(
    @Inject(REDIS_SUBSCRIBER) private readonly subscriber: Redis,
    private readonly gateway: RealtimeGateway,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.subscriber.psubscribe(COMPANY_CHANNEL_PATTERN);

    this.subscriber.on("pmessage", (_pattern, _channel, raw: string) => {
      this.deliver(raw);
    });

    this.logger.log(`assinando ${COMPANY_CHANNEL_PATTERN}`);
  }

  private deliver(raw: string): void {
    let parsed: unknown;

    try {
      parsed = JSON.parse(raw);
    } catch {
      this.logger.warn("evento descartado: JSON inválido");
      return;
    }

    const envelope = realtimeEnvelopeSchema.safeParse(parsed);
    if (!envelope.success) {
      // Envelope desconhecido costuma ser réplica de versão diferente durante um
      // deploy. Descartar é correto: o próximo `metrics.tick` reconcilia a tela.
      this.logger.warn("evento descartado: envelope não reconhecido");
      return;
    }

    const { payload } = parsed as { payload: unknown };
    this.gateway.broadcast(envelope.data.companyId, envelope.data.type, payload);
  }
}
