import { Controller, Get, Inject } from "@nestjs/common";
import { ORDER_STATUSES, isMarketplaceId } from "@sld/domain";
import type { Database } from "@sld/infrastructure";
import { z } from "zod";
import { ZodQuery } from "../../shared/zod.pipe";
import { DATABASE } from "../database/database.module";

/** Teto de página: uma consulta sem limite é um incidente esperando acontecer. */
const MAX_PAGE_SIZE = 100;

const listOrdersSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(25),
  status: z.enum(ORDER_STATUSES).optional(),
  marketplaceId: z
    .string()
    .optional()
    .refine((value) => value === undefined || isMarketplaceId(value), {
      message: "marketplace desconhecido",
    }),
  /** Busca por identificador do marketplace ou título do item. */
  search: z.string().trim().min(1).max(120).optional(),
});

@Controller("orders")
export class OrdersController {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  @Get()
  async list(@ZodQuery(listOrdersSchema) query: z.infer<typeof listOrdersSchema>) {
    const where = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.marketplaceId ? { marketplaceId: query.marketplaceId as never } : {}),
      ...(query.search
        ? {
            OR: [
              { externalId: { contains: query.search, mode: "insensitive" as const } },
              {
                items: {
                  some: { title: { contains: query.search, mode: "insensitive" as const } },
                },
              },
            ],
          }
        : {}),
    };

    // Sem `runInTenantContext` aqui: o `TenantInterceptor` já abriu o contexto
    // da empresa para a requisição inteira, e a extensão do Prisma injeta o
    // `companyId` sozinha. Reabri-lo seria repetir o que já vale.
    {
      // Contagem e página na mesma ida: a tabela precisa das duas para paginar,
      // e duas viagens deixariam o total desalinhado com as linhas.
      const [total, rows] = await Promise.all([
        this.db.order.count({ where }),
        this.db.order.findMany({
          where,
          orderBy: { placedAt: "desc" },
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
          select: {
            id: true,
            externalId: true,
            marketplaceId: true,
            status: true,
            grossAmount: true,
            placedAt: true,
            customer: { select: { nickname: true, externalId: true } },
            items: { select: { title: true, quantity: true } },
          },
        }),
      ]);

      return {
        total,
        page: query.page,
        pageSize: query.pageSize,
        orders: rows.map((order) => ({
          id: order.id,
          externalId: order.externalId,
          marketplaceId: order.marketplaceId,
          status: order.status,
          grossAmountCents: Math.round(Number(order.grossAmount) * 100),
          placedAt: order.placedAt.toISOString(),
          buyer: order.customer?.nickname ?? order.customer?.externalId ?? null,
          title: order.items[0]?.title ?? "Venda",
          itemCount: order.items.length,
          unitCount: order.items.reduce((sum, item) => sum + item.quantity, 0),
        })),
      };
    }
  }
}
