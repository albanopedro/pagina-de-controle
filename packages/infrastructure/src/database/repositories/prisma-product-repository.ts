import type { ProductRepository, ProductSyncResult } from "@sld/application";
import type { Product } from "@sld/domain";
import type { Database } from "../prisma-client";
import { toDecimal } from "../decimal";
import { MissingCompanyContextError } from "../errors";
import { currentCompanyId } from "../tenant/tenant-context";

export class PrismaProductRepository implements ProductRepository {
  constructor(private readonly db: Database) {}

  /**
   * Grava o catálogo inteiro numa transação.
   *
   * Descobre o que já existe com uma consulta só, em vez de um `upsert` por
   * anúncio: um vendedor com mil itens geraria mil idas ao banco, e a
   * sincronização roda periodicamente.
   *
   * Anúncio que sumiu do marketplace **não** é apagado: o histórico de vendas
   * aponta para ele, e apagar levaria o vínculo junto.
   */
  async sync({
    connectionId,
    products,
  }: {
    connectionId: string;
    products: readonly Product[];
  }): Promise<ProductSyncResult> {
    const companyId = currentCompanyId();
    if (!companyId) throw new MissingCompanyContextError("Sincronização de catálogo");

    if (products.length === 0) return { created: 0, updated: 0 };

    return this.db.$transaction(async (tx) => {
      const existing = await tx.product.findMany({
        where: { connectionId, externalId: { in: products.map((p) => p.externalId) } },
        select: { id: true, externalId: true },
      });

      const byExternalId = new Map(existing.map((row) => [row.externalId, row.id]));
      const syncedAt = new Date();
      let created = 0;
      let updated = 0;

      for (const product of products) {
        const data = {
          sku: product.sku ?? null,
          title: product.title,
          category: product.category ?? null,
          imageUrl: product.imageUrl ?? null,
          price: toDecimal(product.price.cents),
          stock: product.stock,
          syncedAt,
        };

        const id = byExternalId.get(product.externalId);

        if (id) {
          await tx.product.update({ where: { id }, data });
          updated += 1;
          continue;
        }

        await tx.product.create({
          data: {
            ...data,
            companyId,
            connectionId,
            marketplaceId: product.marketplaceId,
            externalId: product.externalId,
          },
        });
        created += 1;
      }

      return { created, updated };
    });
  }
}
