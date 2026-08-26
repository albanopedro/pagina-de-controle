import { DataTable, type Column } from "@/components/design-system/data-table";
import { Pagination } from "@/components/design-system/pagination";
import { callApi } from "@/lib/api-client";
import { AUDIT_ACTION_LABEL } from "@/lib/audit-actions";
import { formatDateTime } from "@/lib/format";

export const dynamic = "force-dynamic";

type Entry = {
  id: string;
  action: string;
  entity: string;
  entityId: string | null;
  diff: unknown;
  ip: string | null;
  createdAt: string;
  actor: string | null;
};

type Payload = { total: number; page: number; pageSize: number; entries: Entry[] };

export default async function AuditPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const page = Number((await searchParams)["page"] ?? 1);
  const data = await callApi<Payload>(`/audit?page=${page}&pageSize=30`);

  const columns: Column<Entry>[] = [
    {
      key: "createdAt",
      header: "Quando",
      render: (entry) => (
        <span className="text-content-secondary text-xs">
          {formatDateTime(new Date(entry.createdAt))}
        </span>
      ),
    },
    {
      key: "action",
      header: "Ação",
      render: (entry) => (
        <div className="min-w-0">
          <p className="font-medium">{AUDIT_ACTION_LABEL[entry.action] ?? entry.action}</p>
          <p className="text-content-secondary truncate text-xs">
            {entry.entity}
            {entry.entityId ? ` · ${entry.entityId}` : ""}
          </p>
        </div>
      ),
    },
    {
      key: "actor",
      header: "Quem",
      render: (entry) => entry.actor ?? <span className="text-content-secondary">sistema</span>,
    },
    {
      key: "ip",
      header: "Origem",
      hideOnMobile: true,
      align: "right",
      render: (entry) => <span className="text-content-secondary text-xs">{entry.ip ?? "—"}</span>,
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <header className="space-y-2">
        <h1 className="text-3xl font-bold tracking-tight">Auditoria</h1>
        <p className="text-content-secondary">
          Toda ação administrativa deixa rastro. O registro não pode ser editado nem apagado.
        </p>
      </header>

      <DataTable
        columns={columns}
        rows={data.entries}
        rowKey={(entry) => entry.id}
        empty={{ title: "Nenhum registro ainda" }}
      />

      <Pagination page={data.page} pageSize={data.pageSize} total={data.total} basePath="/audit" />
    </div>
  );
}
