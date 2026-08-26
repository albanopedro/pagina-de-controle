import { DataTable, type Column } from "@/components/design-system/data-table";
import { Pagination } from "@/components/design-system/pagination";
import { StatusFilter } from "@/components/design-system/status-filter";
import { callApi } from "@/lib/api-client";
import { getCompany } from "@/lib/company";
import { formatDateTime, formatInteger, formatMoney } from "@/lib/format";
import { MARKETPLACE_LABEL } from "@/lib/marketplace";
import { SyncProductsButton } from "./sync-button";

export const dynamic = "force-dynamic";

type Product = {
  id: string;
  externalId: string;
  marketplaceId: string;
  sku: string | null;
  title: string;
  category: string | null;
  priceCents: number;
  stock: number;
  syncedAt: string;
};

type Payload = {
  total: number;
  outOfStock: number;
  page: number;
  pageSize: number;
  products: Product[];
};

export default async function ProductsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const company = await getCompany();

  const params = await searchParams;
  const page = Number(params["page"] ?? 1);
  const filter = params["estoque"];

  const query = new URLSearchParams({ page: String(page), pageSize: "25" });
  if (filter === "esgotado") query.set("outOfStock", "true");

  const data = await callApi<Payload>(`/products?${query.toString()}`);

  const columns: Column<Product>[] = [
    {
      key: "title",
      header: "Produto",
      render: (product) => (
        <div className="min-w-0">
          <p className="truncate font-medium">{product.title}</p>
          <p className="text-content-secondary truncate text-xs">
            {product.sku ?? product.externalId}
            {product.category ? ` · ${product.category}` : ""}
          </p>
        </div>
      ),
    },
    {
      key: "marketplace",
      header: "Canal",
      hideOnMobile: true,
      render: (product) => MARKETPLACE_LABEL[product.marketplaceId] ?? product.marketplaceId,
    },
    {
      key: "price",
      header: "Preço",
      align: "right",
      render: (product) => formatMoney(product.priceCents, company.currency),
    },
    {
      key: "stock",
      header: "Estoque",
      align: "right",
      render: (product) =>
        product.stock === 0 ? (
          <span className="text-negative font-semibold">esgotado</span>
        ) : (
          <span className={product.stock <= 5 ? "text-warning" : undefined}>
            {formatInteger(product.stock)}
          </span>
        ),
    },
    {
      key: "syncedAt",
      header: "Sincronizado",
      hideOnMobile: true,
      align: "right",
      render: (product) => (
        <span className="text-content-secondary text-xs">
          {formatDateTime(new Date(product.syncedAt))}
        </span>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2">
          <h1 className="text-3xl font-bold tracking-tight">Produtos</h1>
          <p className="text-content-secondary">
            Catálogo sincronizado dos canais conectados.
            {data.outOfStock > 0
              ? ` ${formatInteger(data.outOfStock)} sem estoque.`
              : " Nenhum item sem estoque."}
          </p>
        </div>

        <SyncProductsButton />
      </header>

      <StatusFilter
        basePath="/products"
        paramName="estoque"
        current={filter}
        options={[{ value: "esgotado", label: "Sem estoque" }]}
      />

      <DataTable
        columns={columns}
        rows={data.products}
        rowKey={(product) => product.id}
        empty={{
          title: filter ? "Nenhum produto sem estoque" : "Catálogo vazio",
          description: filter
            ? "Tudo com estoque disponível."
            : "Sincronize o catálogo para trazer os anúncios dos canais conectados.",
        }}
      />

      <Pagination
        page={data.page}
        pageSize={data.pageSize}
        total={data.total}
        basePath="/products"
        filters={{ estoque: filter }}
      />
    </div>
  );
}
