import type { Product } from "@sld/domain";

export type ProductSyncResult = {
  created: number;
  updated: number;
};

export interface ProductRepository {
  /**
   * Sincroniza o catálogo de uma conexão.
   *
   * Idempotente por `(connectionId, externalId)`: a sincronização roda repetida
   * e não pode duplicar anúncio.
   */
  sync(input: { connectionId: string; products: readonly Product[] }): Promise<ProductSyncResult>;
}
