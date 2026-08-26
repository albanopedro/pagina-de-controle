import { EmptyState } from "@/components/design-system/states";
import { cn } from "@/lib/utils";

export type Column<T> = {
  key: string;
  header: string;
  /** Alinhamento à direita para número: a vírgula fica na mesma coluna visual. */
  align?: "left" | "right";
  /** Some abaixo de `sm`. Numa lista larga, o essencial precisa caber no celular. */
  hideOnMobile?: boolean;
  render: (row: T) => React.ReactNode;
};

/**
 * Tabela de leitura.
 *
 * Server Component de propósito: a página busca os dados, pagina pela URL e não
 * envia JavaScript nenhum para ordenar ou filtrar no cliente. Uma tabela de
 * pedidos com filtro no servidor não precisa de estado no browser, e é isso que
 * mantém a primeira renderização rápida.
 *
 * Virtualização entra quando existir uma tela que mostre milhares de linhas de
 * uma vez — com paginação de 25, seria complexidade sem ganho.
 */
export function DataTable<T>({
  columns,
  rows,
  rowKey,
  empty,
}: {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  empty: { title: string; description?: string };
}) {
  if (rows.length === 0) {
    return (
      <EmptyState
        title={empty.title}
        {...(empty.description ? { description: empty.description } : {})}
      />
    );
  }

  return (
    <div className="border-border-subtle bg-surface-1 overflow-x-auto rounded-xl border">
      <table className="w-full min-w-[36rem] border-collapse text-sm">
        <thead>
          <tr className="border-border-subtle border-b">
            {columns.map((column) => (
              <th
                key={column.key}
                scope="col"
                className={cn(
                  "text-content-secondary px-5 py-3 text-xs font-medium tracking-wider uppercase",
                  column.align === "right" ? "text-right" : "text-left",
                  column.hideOnMobile && "hidden sm:table-cell",
                )}
              >
                {column.header}
              </th>
            ))}
          </tr>
        </thead>

        <tbody className="divide-border-subtle divide-y">
          {rows.map((row) => (
            <tr key={rowKey(row)} className="hover:bg-surface-2 transition-colors">
              {columns.map((column) => (
                <td
                  key={column.key}
                  className={cn(
                    "px-5 py-3",
                    column.align === "right" ? "tabular text-right" : "text-left",
                    column.hideOnMobile && "hidden sm:table-cell",
                  )}
                >
                  {column.render(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
