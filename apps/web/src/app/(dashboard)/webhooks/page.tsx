import { DataTable, type Column } from "@/components/design-system/data-table";
import { Pagination } from "@/components/design-system/pagination";
import { StatusFilter } from "@/components/design-system/status-filter";
import { callApi } from "@/lib/api-client";
import { formatDateTime } from "@/lib/format";
import { MARKETPLACE_LABEL } from "@/lib/marketplace";
import { WEBHOOK_STATUS_LABEL, WEBHOOK_STATUS_TONE } from "@/lib/webhook-status";
import { reprocessWebhookEvent } from "./actions";

export const dynamic = "force-dynamic";

const WEBHOOK_STATUSES = ["RECEIVED", "PROCESSED", "FAILED", "IGNORED"];

type WebhookEvent = {
  id: string;
  marketplaceId: string;
  topic: string;
  status: string;
  attempts: number;
  error: string | null;
  reprocessable: boolean;
  receivedAt: string;
  processedAt: string | null;
};

type Payload = { total: number; page: number; pageSize: number; events: WebhookEvent[] };

export default async function WebhooksPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const params = await searchParams;
  const page = Number(params["page"] ?? 1);
  const status = params["status"];

  const query = new URLSearchParams({ page: String(page), pageSize: "30" });
  if (status) query.set("status", status);

  const data = await callApi<Payload>(`/webhook-events?${query.toString()}`);

  const columns: Column<WebhookEvent>[] = [
    {
      key: "receivedAt",
      header: "Quando",
      render: (event) => (
        <span className="text-content-secondary">{formatDateTime(new Date(event.receivedAt))}</span>
      ),
    },
    {
      key: "marketplace",
      header: "Canal",
      render: (event) => MARKETPLACE_LABEL[event.marketplaceId] ?? event.marketplaceId,
    },
    {
      key: "status",
      header: "Status",
      render: (event) => (
        <div className="min-w-0">
          <p className={WEBHOOK_STATUS_TONE[event.status] ?? "text-content-secondary"}>
            {WEBHOOK_STATUS_LABEL[event.status] ?? event.status}
          </p>
          {event.error ? (
            <p className="text-content-tertiary truncate text-xs" title={event.error}>
              {event.error}
            </p>
          ) : null}
        </div>
      ),
    },
    {
      key: "attempts",
      header: "Tentativas",
      align: "right",
      hideOnMobile: true,
      render: (event) => event.attempts,
    },
    {
      key: "actions",
      header: "",
      align: "right" as const,
      render: (event: WebhookEvent) =>
        event.reprocessable ? (
          <form action={reprocessWebhookEvent}>
            <input type="hidden" name="eventId" value={event.id} />
            <button
              type="submit"
              className="border-border-subtle text-content-secondary hover:border-brand hover:text-brand rounded-lg border px-3 py-1.5 text-sm transition-colors"
            >
              Reprocessar
            </button>
          </form>
        ) : null,
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <header className="space-y-2">
        <h1 className="text-3xl font-bold tracking-tight">Webhooks</h1>
        <p className="text-content-secondary">
          Toda notificação recebida dos marketplaces, do mais recente para o mais antigo. O que
          falhou pode ser reprocessado sem esperar o marketplace reenviar.
        </p>
      </header>

      <StatusFilter
        basePath="/webhooks"
        current={status}
        options={WEBHOOK_STATUSES.map((value) => ({
          value,
          label: WEBHOOK_STATUS_LABEL[value] ?? value,
        }))}
      />

      <DataTable
        columns={columns}
        rows={data.events}
        rowKey={(event) => event.id}
        empty={{
          title: status ? "Nenhum evento com esse status" : "Nenhum webhook recebido ainda",
        }}
      />

      <Pagination
        page={data.page}
        pageSize={data.pageSize}
        total={data.total}
        basePath="/webhooks"
        filters={{ status: status }}
      />
    </div>
  );
}
