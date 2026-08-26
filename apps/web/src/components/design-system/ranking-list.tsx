import { cn } from "@/lib/utils";
import { EmptyState } from "./states";

export type RankingItem = {
  id: string;
  title: string;
  value: string;
  meta?: string;
  imageUrl?: string;
};

/**
 * Ranking de produtos ou categorias.
 *
 * A posição vem antes do título e em tabular: numa TV, a ordem é lida antes do
 * texto, e números de largura variável fariam a coluna dançar a cada venda.
 */
export function RankingList({
  items,
  density = "desktop",
  limit,
  className,
}: {
  items: RankingItem[];
  density?: "desktop" | "tv";
  /** Corta a lista no lugar de deixá-la estourar: numa TV não existe rolagem. */
  limit?: number;
  className?: string;
}) {
  if (items.length === 0) {
    return (
      <EmptyState
        title="Nenhuma venda ainda"
        description="O ranking aparece na primeira venda do dia."
      />
    );
  }

  const tv = density === "tv";
  const visible = limit ? items.slice(0, limit) : items;

  return (
    <ol className={cn("divide-border-subtle divide-y", className)}>
      {visible.map((item, index) => (
        <li key={item.id} className={cn("flex items-center gap-4", tv ? "py-4" : "py-3")}>
          <span
            className={cn(
              "tabular text-content-tertiary w-8 shrink-0 font-bold",
              tv ? "text-3xl" : "text-lg",
            )}
          >
            {index + 1}
          </span>

          <div className="min-w-0 flex-1">
            <p className={cn("truncate font-medium", tv ? "text-2xl" : "text-sm")}>{item.title}</p>
            {item.meta && (
              <p className={cn("text-content-secondary truncate", tv ? "text-lg" : "text-xs")}>
                {item.meta}
              </p>
            )}
          </div>

          <span
            className={cn("tabular text-brand shrink-0 font-bold", tv ? "text-2xl" : "text-sm")}
          >
            {item.value}
          </span>
        </li>
      ))}
    </ol>
  );
}
