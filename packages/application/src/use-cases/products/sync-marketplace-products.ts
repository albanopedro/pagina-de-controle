import type { ConnectionRepository } from "../../ports/connection-repository";
import type { ProductRepository, ProductSyncResult } from "../../ports/product-repository";
import type { ProviderFactory } from "../../ports/provider-factory";
import type { TenantScope } from "../../ports/tenant-scope";
import type { UseCase } from "../../use-case";

export type SyncMarketplaceProductsDeps = {
  connections: ConnectionRepository;
  providers: ProviderFactory;
  products: ProductRepository;
  tenants: TenantScope;
};

/**
 * Traz o catálogo de uma conexão para o banco.
 *
 * Separado da ingestão de pedidos de propósito: produto muda devagar e é lido
 * em lote, venda chega a qualquer momento e precisa de latência baixa. Misturar
 * os dois faria uma sincronização de catálogo atrasar a venda seguinte.
 *
 * Canal que não expõe catálogo simplesmente não sincroniza — é o que a
 * capacidade `catalog` do provider declara.
 */
export class SyncMarketplaceProducts implements UseCase<
  { connectionId: string },
  ProductSyncResult
> {
  private readonly connections: ConnectionRepository;
  private readonly providers: ProviderFactory;
  private readonly products: ProductRepository;
  private readonly tenants: TenantScope;

  constructor(deps: SyncMarketplaceProductsDeps) {
    this.connections = deps.connections;
    this.providers = deps.providers;
    this.products = deps.products;
    this.tenants = deps.tenants;
  }

  async execute({ connectionId }: { connectionId: string }): Promise<ProductSyncResult> {
    const empty = { created: 0, updated: 0 };

    const connection = await this.connections.findById(connectionId);
    if (!connection) return empty;

    const provider = await this.providers.forCompany(
      connection.companyId,
      connection.marketplaceId,
    );

    if (!provider?.capabilities.catalog) return empty;

    const products = await provider.listProducts(connection);
    if (products.length === 0) return empty;

    return this.tenants.runFor(connection.companyId, async () =>
      this.products.sync({ connectionId, products }),
    );
  }
}
