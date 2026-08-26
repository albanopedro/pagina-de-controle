import {
  BadRequestException,
  Controller,
  Get,
  Inject,
  NotFoundException,
  Param,
  Post,
} from "@nestjs/common";
import type { ProviderFactory } from "@sld/application";
import { currentTraceId, type CurrentCompany, type Database } from "@sld/infrastructure";
import type { Queue } from "bullmq";
import { z } from "zod";
import { ZodQuery } from "../../shared/zod.pipe";
import { AuditService } from "../audit/audit.service";
import { DATABASE } from "../database/database.module";
import { CURRENT_COMPANY } from "../tenant/tenant.tokens";
import { ORDER_QUEUE, PROVIDER_FACTORY } from "./ingestion.tokens";

const MAX_PAGE_SIZE = 100;

const listSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(25),
  status: z.enum(["RECEIVED", "PROCESSED", "FAILED", "IGNORED"]).optional(),
});

/**
 * Fila morta dos webhooks: lê o que chegou e permite reprocessar o que falhou.
 *
 * Só o que tem `connectionId` conhecido pode ser reprocessado — um evento sem
 * dono (assinatura inválida, conta desconhecida) nunca chegou a ser enfileirado
 * e não tem para onde voltar.
 */
@Controller("webhook-events")
export class WebhookEventsController {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(PROVIDER_FACTORY) private readonly providers: ProviderFactory,
    @Inject(ORDER_QUEUE) private readonly queue: Queue,
    private readonly audit: AuditService,
    @Inject(CURRENT_COMPANY) private readonly company: CurrentCompany,
  ) {}

  @Get()
  async list(@ZodQuery(listSchema) query: z.infer<typeof listSchema>) {
    const where = { ...(query.status ? { status: query.status } : {}) };

    // O `TenantInterceptor` já abriu o contexto da empresa.
    const [total, rows] = await Promise.all([
      this.db.webhookEvent.count({ where }),
      this.db.webhookEvent.findMany({
        where,
        orderBy: { receivedAt: "desc" },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        select: {
          id: true,
          marketplaceId: true,
          topic: true,
          status: true,
          attempts: true,
          error: true,
          connectionId: true,
          receivedAt: true,
          processedAt: true,
        },
      }),
    ]);

    return {
      total,
      page: query.page,
      pageSize: query.pageSize,
      events: rows.map((row) => ({
        id: row.id,
        marketplaceId: row.marketplaceId,
        topic: row.topic,
        status: row.status,
        attempts: row.attempts,
        error: row.error,
        reprocessable: row.status === "FAILED" && row.connectionId !== null,
        receivedAt: row.receivedAt.toISOString(),
        processedAt: row.processedAt?.toISOString() ?? null,
      })),
    };
  }

  @Post(":id/reprocess")
  async reprocess(@Param("id") id: string) {
    const outcome = await (async () => {
      const event = await this.db.webhookEvent.findUnique({
        where: { id },
        select: { id: true, status: true, connectionId: true, marketplaceId: true, payload: true },
      });

      if (!event) return { kind: "not-found" as const };
      if (event.status !== "FAILED" || !event.connectionId) {
        return { kind: "not-reprocessable" as const };
      }
      // Corpo expurgado pela retenção de 90 dias: a linha continua para
      // auditoria, mas não há o que reenviar. Dizer isso é melhor que falhar
      // como "ilegível", que sugere defeito onde houve política.
      if (event.payload === null) return { kind: "purged" as const };

      const provider = await this.providers.forCompany(
        await this.company.id(),
        event.marketplaceId,
      );
      if (!provider) return { kind: "no-provider" as const };

      const raw = {
        headers: {},
        rawBody: Buffer.from(JSON.stringify(event.payload)),
        path: "",
      };

      const order = provider.parseWebhook(raw).find((parsed) => parsed.resource.kind === "order");

      if (!order || order.resource.kind !== "order") return { kind: "unparseable" as const };

      return {
        kind: "queued" as const,
        connectionId: event.connectionId,
        externalOrderId: order.resource.externalId,
      };
    })();

    if (outcome.kind === "not-found") throw new NotFoundException("Evento não encontrado");
    if (outcome.kind === "purged") {
      throw new BadRequestException(
        "O corpo desta notificação foi descartado pela retenção de 90 dias e não pode ser reenviado",
      );
    }
    if (outcome.kind === "not-reprocessable" || outcome.kind === "unparseable") {
      throw new BadRequestException("Só é possível reprocessar eventos com falha");
    }
    if (outcome.kind === "no-provider") {
      throw new BadRequestException("Provedor não disponível para esta conexão");
    }

    // Enfileira **antes** de marcar como `RECEIVED`. Na ordem inversa, uma
    // falha no enfileiramento deixava o evento fora de `FAILED` — e
    // `reprocessable` exige `FAILED`, então ele ficava sem fila e sem botão,
    // impossível de recuperar pela interface.
    await this.queue.add("ingest", {
      connectionId: outcome.connectionId,
      externalOrderId: outcome.externalOrderId,
      webhookEventId: id,
      ...(currentTraceId() ? { traceId: currentTraceId() } : {}),
      receivedAt: Date.now(),
    });

    await this.db.webhookEvent.update({
      where: { id },
      data: { status: "RECEIVED", attempts: 0, error: null },
    });

    await this.audit.record({
      action: "webhook_event.reprocessed",
      entity: "WebhookEvent",
      entityId: id,
    });

    return { reprocessed: true };
  }
}
