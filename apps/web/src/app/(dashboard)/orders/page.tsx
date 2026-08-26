import { ORDER_STATUSES } from "@sld/domain";
import { DataTable, type Column } from "@/components/design-system/data-table";
import { Pagination } from "@/components/design-system/pagination";
import { StatusFilter } from "@/components/design-system/status-filter";
import { callApi } from "@/lib/api-client";
import { getCompany } from "@/lib/company";
import { formatDateTime, formatInteger, formatMoney } from "@/lib/format";
import { MARKETPLACE_LABEL } from "@/lib/marketplace";
import { ORDER_STATUS_LABEL, ORDER_STATUS_TONE } from "@/lib/order-status";

export const dynamic = "force-dynamic";

type Order = {
  id: string;
  externalId: string;
  marketplaceId: string;
  status: string;
  grossAmountCents: number;
  placedAt: string;
  buyer: string | null;
  title: string;
  itemCount: number;
  unitCount: number;
};

type Payload = { total: number; page: number; pageSize: number; orders: Order[] };

export default async function OrdersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { currency } = await getCompany();

  const params = await searchParams;
  const page = Number(params["page"] ?? 1);
  const status = params["status"];

  const query = new URLSearchParams({ page: String(page), pageSize: "25" });
  if (status) query.set("status", status);

  const data = await callApi<Payload>(`/orders?${query.toString()}`);

  const columns: Column<Order>[] = [
    {
      key: "placedAt",
      header: "Quando",
      render: (order) => (
        <span className="text-content-secondary">{formatDateTime(new Date(order.placedAt))}</span>
      ),
    },
    {
      key: "title",
      header: "Venda",
      render: (order) => (
        <div className="min-w-0">
          <p className="truncate font-medium">{order.title}</p>
          <p className="text-content-secondary truncate text-xs">
            {order.externalId}
            {order.itemCount > 1 ? ` · ${formatInteger(order.itemCount)} itens` : ""}
          </p>
        </div>
      ),
    },
    {
      key: "marketplace",
      header: "Canal",
      hideOnMobile: true,
      render: (order) => MARKETPLACE_LABEL[order.marketplaceId] ?? order.marketplaceId,
    },
    {
      key: "status",
      header: "Status",
      render: (order) => (
        <span className={ORDER_STATUS_TONE[order.status] ?? "text-content-secondary"}>
          {ORDER_STATUS_LABEL[order.status] ?? order.status}
        </span>
      ),
    },
    {
      key: "amount",
      header: "Valor",
      align: "right",
      render: (order) => (
        <span className="font-semibold">{formatMoney(order.grossAmountCents, currency)}</span>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <header className="space-y-2">
        <h1 className="text-3xl font-bold tracking-tight">Vendas</h1>
        <p className="text-content-secondary">
          Todos os pedidos recebidos, do mais recente para o mais antigo.
        </p>
      </header>

      <StatusFilter
        basePath="/orders"
        current={status}
        options={ORDER_STATUSES.map((value) => ({
          value,
          label: ORDER_STATUS_LABEL[value] ?? value,
        }))}
      />

      <DataTable
        columns={columns}
        rows={data.orders}
        rowKey={(order) => order.id}
        empty={{
          title: status ? "Nenhuma venda com esse status" : "Nenhuma venda ainda",
          description: status
            ? "Tente outro filtro."
            : "Conecte um marketplace em Integrações para começar a receber vendas.",
        }}
      />

      <Pagination
        page={data.page}
        pageSize={data.pageSize}
        total={data.total}
        basePath="/orders"
        filters={{ status: status }}
      />
    </div>
  );
}
