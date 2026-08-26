import { Controller, Get, Inject } from "@nestjs/common";
import type { Database } from "@sld/infrastructure";
import { z } from "zod";
import { ZodQuery } from "../../shared/zod.pipe";
import { DATABASE } from "../database/database.module";

const listSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(30),
});

/**
 * Leitura do histórico de ações.
 *
 * Só leitura, e de propósito: a tabela é append-only. Uma rota que permitisse
 * apagar linha destruiria justamente a propriedade que a faz valer alguma coisa.
 *
 * Sem autor: não há usuários. Sobra o que interessa numa instalação de um
 * operador só — o que mudou, quando e de onde. A pergunta ali nunca é "quem
 * fez", e sim "o que mudou antes de isto quebrar".
 */
@Controller("audit")
export class AuditController {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  @Get()
  async list(@ZodQuery(listSchema) query: z.infer<typeof listSchema>) {
    // O `TenantInterceptor` já abriu o contexto da empresa; a extensão do
    // Prisma injeta o `companyId` sozinha.
    const [total, entries] = await Promise.all([
      this.db.auditLog.count(),
      this.db.auditLog.findMany({
        orderBy: { createdAt: "desc" },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        select: {
          id: true,
          action: true,
          entity: true,
          entityId: true,
          diff: true,
          ip: true,
          createdAt: true,
        },
      }),
    ]);

    return {
      total,
      page: query.page,
      pageSize: query.pageSize,
      entries: entries.map((entry) => ({
        id: entry.id,
        action: entry.action,
        entity: entry.entity,
        entityId: entry.entityId,
        diff: entry.diff,
        ip: entry.ip,
        createdAt: entry.createdAt.toISOString(),
      })),
    };
  }
}
