import { Controller, Get, Inject, Post } from "@nestjs/common";
import type { SyncMarketplaceProducts } from "@sld/application";
import { runWithoutTenant, type CurrentCompany, type Database } from "@sld/infrastructure";
import { z } from "zod";
import { ZodQuery } from "../../shared/zod.pipe";
import { DATABASE } from "../database/database.module";
import { SYNC_PRODUCTS } from "../ingestion/ingestion.tokens";
import { CURRENT_COMPANY } from "../tenant/tenant.tokens";

const listProductsSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  /** `true` filtra apenas os esgotados — é o alerta que a operação usa. */
  outOfStock: z
    .enum(["true", "false"])
    .optional()
    .transform((value) => value === "true"),
  search: z.string().trim().min(1).max(120).optional(),
});

@Controller("products")
export class ProductsController {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(SYNC_PRODUCTS) private readonly syncProducts: SyncMarketplaceProducts,
    @Inject(CURRENT_COMPANY) private readonly company: CurrentCompany,
  ) {}

  @Get()
  async list(@ZodQuery(listProductsSchema) query: z.infer<typeof listProductsSchema>) {
    const where = {
      ...(query.outOfStock ? { stock: 0 } : {}),
      ...(query.search
        ? {
            OR: [
              { title: { contains: query.search, mode: "insensitive" as const } },
              { sku: { contains: query.search, mode: "insensitive" as const } },
            ],
          }
        : {}),
    };

    // O `TenantInterceptor` já abriu o contexto da empresa; a extensão do
    // Prisma injeta o `companyId` sozinha.
    const [total, outOfStock, rows] = await Promise.all([
      this.db.product.count({ where }),
      this.db.product.count({ where: { stock: 0 } }),
      this.db.product.findMany({
        where,
        // Esgotados primeiro: é o que exige ação.
        orderBy: [{ stock: "asc" }, { title: "asc" }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        select: {
          id: true,
          externalId: true,
          marketplaceId: true,
          sku: true,
          title: true,
          category: true,
          price: true,
          stock: true,
          syncedAt: true,
        },
      }),
    ]);

    return {
      total,
      outOfStock,
      page: query.page,
      pageSize: query.pageSize,
      products: rows.map((product) => ({
        id: product.id,
        externalId: product.externalId,
        marketplaceId: product.marketplaceId,
        sku: product.sku,
        title: product.title,
        category: product.category,
        priceCents: Math.round(Number(product.price) * 100),
        stock: product.stock,
        syncedAt: product.syncedAt.toISOString(),
      })),
    };
  }

  /** Sincroniza o catálogo de todas as conexões ativas da empresa. */
  @Post("sync")
  async sync() {
    const connections = await runWithoutTenant(async () =>
      this.db.marketplaceConnection.findMany({
        where: { companyId: await this.company.id(), status: "ACTIVE" },
        select: { id: true },
      }),
    );

    let created = 0;
    let updated = 0;

    for (const connection of connections) {
      const result = await this.syncProducts.execute({ connectionId: connection.id });
      created += result.created;
      updated += result.updated;
    }

    return { created, updated, connections: connections.length };
  }
}
