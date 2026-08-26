import {
  BadRequestException,
  Controller,
  HttpCode,
  Inject,
  Logger,
  Param,
  Post,
  Req,
} from "@nestjs/common";
import type { MarketplaceProvider, ProviderFactory } from "@sld/application";
import { isMarketplaceId, type MarketplaceId } from "@sld/domain";
import {
  currentTraceId,
  runWithoutTenant,
  type Database,
  type Redis,
  type ServiceMetrics,
} from "@sld/infrastructure";
import type { Queue } from "bullmq";
import type { Request } from "express";
import { RateLimit } from "../security/rate-limit.decorator";
import { DATABASE } from "../database/database.module";
import { REDIS } from "../redis/redis.module";
import { SERVICE_METRICS } from "../observability/observability.tokens";
import { ORDER_QUEUE, PROVIDER_FACTORY } from "./ingestion.tokens";

/** A reivindicação confirmada cobre com folga o reenvio de qualquer marketplace. */
const IDEMPOTENCY_TTL_SECONDS = 24 * 60 * 60;

/**
 * Janela de reserva enquanto o evento ainda não foi enfileirado.
 *
 * Muito menor que o TTL confirmado de propósito: se o processo morrer entre
 * reivindicar e enfileirar, a chave some em minutos em vez de prender o reenvio
 * por 24h. O reenvio que chegar depois reconquista a chave e enfileira de novo —
 * e reenfileirar é inofensivo, porque o repositório de pedidos faz upsert por
 * `(connectionId, externalId)`.
 */
const RESERVATION_TTL_SECONDS = 2 * 60;

type RawRequest = Request & { rawBody?: Buffer };

/**
 * Porta de entrada dos webhooks.
 *
 * O controller faz o mínimo possível e responde rápido: verifica assinatura,
 * marca idempotência, enfileira e devolve 200. Nada de I/O de negócio aqui — o
 * Mercado Livre exige resposta em cerca de 500ms e **desabilita a aplicação**
 * quando o ack demora de forma recorrente.
 *
 * Quem chama é o marketplace, não uma pessoa: a autenticação desta rota é a
 * assinatura do payload, verificada pelo provider.
 */
@Controller("webhooks")
export class WebhookController {
  private readonly logger = new Logger(WebhookController.name);

  constructor(
    @Inject(PROVIDER_FACTORY) private readonly providers: ProviderFactory,
    @Inject(ORDER_QUEUE) private readonly queue: Queue,
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(DATABASE) private readonly db: Database,
    @Inject(SERVICE_METRICS) private readonly metrics: ServiceMetrics,
  ) {}
  // Cota alta e por origem: uma loja em pico dispara centenas de notificações
  // em segundos, e recusá-las faria o marketplace reenviar — ou desabilitar a
  // aplicação. O limite aqui é contra abuso, não contra volume legítimo.
  @RateLimit({ limit: 6_000, windowSeconds: 60, scope: "ip" })
  @Post(":provider")
  @HttpCode(200)
  async receive(
    @Param("provider") providerParam: string,
    @Req() request: RawRequest,
  ): Promise<{ received: true }> {
    const marketplaceId = providerParam.toUpperCase().replace(/-/g, "_");

    if (!isMarketplaceId(marketplaceId)) {
      throw new BadRequestException("Marketplace desconhecido");
    }

    // `rawBody` vem de `NestFactory.create(..., { rawBody: true })`. O fallback
    // existe só para um corpo genuinamente vazio — e avisa alto, porque se ele
    // for tomado com corpo presente, a configuração regrediu e toda assinatura
    // calculada sobre bytes (Shopee) passa a ser recusada em silêncio.
    if (!request.rawBody && request.body) {
      this.logger.error(
        "rawBody ausente com corpo presente: verifique `rawBody: true` no NestFactory. " +
          "Assinaturas sobre bytes serão recusadas.",
      );
    }

    const rawBody = request.rawBody ?? Buffer.from(JSON.stringify(request.body ?? {}));

    const raw = {
      headers: request.headers,
      rawBody,
      path: request.path,
    };

    // A empresa só é conhecida depois de resolver a conta que notificou, mas a
    // verificação da assinatura precisa acontecer antes de qualquer trabalho.
    // Resolvemos a conexão primeiro, e o provider sai da empresa dela.
    const owner = await this.resolveOwner(marketplaceId, raw);

    if (!owner) {
      this.logger.warn(`webhook ${marketplaceId}: nenhuma conexão ativa reconhece a notificação`);
      this.metrics.webhooksReceived.inc({ marketplace: marketplaceId, outcome: "sem_conexao" });
      await this.record(marketplaceId, raw, false, "IGNORED");
      return { received: true };
    }

    const { provider, connectionId, companyId } = owner;
    const verification = provider.verifyWebhook(raw);

    if (!verification.valid) {
      // 200 mesmo assim, de propósito: devolver erro faria o marketplace
      // reenviar indefinidamente um payload que nunca vamos aceitar.
      this.logger.warn(`webhook ${marketplaceId} recusado: ${verification.reason}`);
      this.metrics.webhooksReceived.inc({
        marketplace: marketplaceId,
        outcome: "assinatura_invalida",
      });
      await this.record(marketplaceId, raw, false, "IGNORED");
      return { received: true };
    }

    const events = provider.parseWebhook(raw);
    const eventId = verification.externalEventId;

    if (eventId && !(await this.claim(marketplaceId, eventId))) {
      // Reenvio do mesmo evento: já está na fila ou já foi processado.
      this.metrics.webhooksReceived.inc({ marketplace: marketplaceId, outcome: "repetido" });
      return { received: true };
    }

    this.metrics.webhooksReceived.inc({ marketplace: marketplaceId, outcome: "aceito" });

    const webhookEventId = await this.record(
      marketplaceId,
      raw,
      true,
      "RECEIVED",
      eventId,
      connectionId,
      companyId,
    );

    try {
      for (const event of events) {
        if (event.resource.kind !== "order") continue;

        await this.queue.add("ingest", {
          connectionId,
          externalOrderId: event.resource.externalId,
          webhookEventId,
          // Viajam com o job para que o log do worker se ligue a este webhook e
          // a latência seja medida do recebimento, não do início do processamento.
          ...(currentTraceId() ? { traceId: currentTraceId() } : {}),
          receivedAt: Date.now(),
        });
      }

      // Enfileirou: a reivindicação vira definitiva. Com 24h, os reenvios do
      // marketplace — que repetem o evento em minutos, não em dias — caem na
      // deduplicação em vez de reprocessar. Reenfileirar seria inofensivo, mas
      // caro: reescrever o mesmo pedido, os mesmos itens, por nada.
      await this.confirm(marketplaceId, eventId);
    } catch (error) {
      // A chave de idempotência foi reivindicada antes de enfileirar. Se o
      // enfileiramento falha e ela fica de pé, o reenvio do marketplace é
      // descartado como repetido pelas próximas 24 horas — e a venda se perde
      // em silêncio. Liberar a chave devolve o reenvio ao caminho normal.
      if (eventId) await this.release(marketplaceId, eventId);
      await this.markEventFailed(webhookEventId, error);

      throw error;
    }

    return { received: true };
  }

  /** Chave de idempotência de um evento — reserva e reivindicação usam a mesma. */
  private idempotencyKey(marketplaceId: string, eventId: string): string {
    return `idem:${marketplaceId}:${eventId}`;
  }

  /** Devolve o evento ao caminho normal quando não conseguimos enfileirá-lo. */
  private async release(marketplaceId: string, eventId: string): Promise<void> {
    try {
      await this.redis.del(this.idempotencyKey(marketplaceId, eventId));
    } catch {
      // Melhor-esforço: se o Redis também está fora, a chave expira em minutos.
    }
  }

  /** Converte a reserva curta em reivindicação definitiva de 24h. */
  private async confirm(marketplaceId: string, eventId: string | undefined): Promise<void> {
    if (!eventId) return;

    try {
      await this.redis.expire(this.idempotencyKey(marketplaceId, eventId), IDEMPOTENCY_TTL_SECONDS);
    } catch {
      // Melhor-esforço: se a confirmação falha, a reserva expira e o reenvio
      // reenfileira — e o upsert do repositório torna isso inofensivo.
    }
  }

  private async markEventFailed(webhookEventId: string, error: unknown): Promise<void> {
    const reason = error instanceof Error ? error.message : String(error);
    this.logger.error(`falha ao enfileirar webhook ${webhookEventId}: ${reason}`);

    try {
      await runWithoutTenant(async () =>
        this.db.webhookEvent.update({
          where: { id: webhookEventId },
          data: { status: "FAILED", error: reason.slice(0, 1_000) },
        }),
      );
    } catch {
      // Registrar a falha é melhor-esforço; o erro original é o que importa.
    }
  }

  /**
   * `SET NX` devolve falso quando a chave já existe: o evento é repetido.
   *
   * A TTL curta faz desta uma reserva, não uma reivindicação definitiva — a
   * reivindicação de verdade é a `confirm` depois de enfileirar.
   */
  private async claim(marketplaceId: string, eventId: string): Promise<boolean> {
    const claimed = await this.redis.set(
      this.idempotencyKey(marketplaceId, eventId),
      "1",
      "EX",
      RESERVATION_TTL_SECONDS,
      "NX",
    );

    return claimed === "OK";
  }

  /**
   * Descobre de quem é a notificação.
   *
   * O provider é resolvido a partir da empresa dona da conta — cada uma pode ter
   * cadastrado a própria aplicação no marketplace, com credenciais diferentes.
   * A leitura da conta usa um parse tolerante: se o corpo não for reconhecível,
   * não há dono e o evento é descartado.
   */
  private async resolveOwner(
    marketplaceId: MarketplaceId,
    raw: { headers: unknown; rawBody: Buffer; path: string },
  ): Promise<
    { provider: MarketplaceProvider; connectionId: string; companyId: string } | undefined
  > {
    const externalAccountId = readAccountId(raw.rawBody);
    if (!externalAccountId) return undefined;

    const connection = await runWithoutTenant(async () =>
      this.db.marketplaceConnection.findFirst({
        where: { marketplaceId, externalAccountId, status: "ACTIVE" },
        select: { id: true, companyId: true },
      }),
    );

    if (!connection) return undefined;

    const provider = await this.providers.forCompany(connection.companyId, marketplaceId);
    if (!provider) return undefined;

    return { provider, connectionId: connection.id, companyId: connection.companyId };
  }

  /**
   * Auditoria durável: permite reprocessar e investigar o que chegou.
   *
   * `connectionId`/`companyId` só existem quando um dono foi resolvido —
   * sem eles, o evento fica órfão de propósito (nenhuma empresa o enxerga) e
   * não pode ser reprocessado, só descartado.
   */
  private async record(
    marketplaceId: string,
    raw: { headers: unknown; rawBody: Buffer },
    signatureValid: boolean,
    status: "RECEIVED" | "IGNORED",
    externalEventId?: string,
    connectionId?: string,
    companyId?: string,
  ): Promise<string> {
    const event = await runWithoutTenant(async () =>
      this.db.webhookEvent.create({
        data: {
          marketplaceId: marketplaceId as never,
          connectionId: connectionId ?? null,
          companyId: companyId ?? null,
          topic: "orders",
          payload: safeJson(raw.rawBody),
          signatureValid,
          status,
          externalEventId: externalEventId ?? null,
        },
        select: { id: true },
      }),
    );

    return event.id;
  }
}

/**
 * Extrai a conta do marketplace sem confiar no conteúdo.
 *
 * Cada canal usa um nome diferente para o mesmo campo, e neste ponto ainda não
 * há provider para delegar — é ele que estamos tentando descobrir.
 */
function readAccountId(body: Buffer): string | undefined {
  const payload = safeJson(body) as Record<string, unknown>;

  for (const key of ["user_id", "seller_id", "shop_id", "merchant_id"]) {
    const value = payload[key];
    if (typeof value === "string" || typeof value === "number") return String(value);
  }

  return undefined;
}

function safeJson(body: Buffer): object {
  try {
    return JSON.parse(body.toString("utf8")) as object;
  } catch {
    return { raw: body.toString("utf8").slice(0, 2_000) };
  }
}
