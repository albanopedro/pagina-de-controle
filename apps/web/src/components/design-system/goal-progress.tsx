import { cn } from "@/lib/utils";
import { formatMoney, formatPercent } from "@/lib/format";

/**
 * Progresso da meta.
 *
 * A barra satura em 100% mas o número não: bater 240% da meta é informação que
 * o time quer ver, e cortar isso na exibição seria mentir por omissão.
 */
export function GoalProgress({
  achievedCents,
  targetCents,
  percentage,
  density = "desktop",
  currency,
  className,
}: {
  achievedCents: number;
  targetCents: number;
  percentage: number;
  density?: "desktop" | "tv";
  /** Moeda da empresa. Omitida, cai no padrão de `formatMoney`. */
  currency?: string;
  className?: string;
}) {
  const remaining = Math.max(targetCents - achievedCents, 0);
  const tv = density === "tv";
  const money = (cents: number) => formatMoney(cents, currency);

  return (
    <div className={cn("space-y-3", className)}>
      <div className="flex items-end justify-between gap-4">
        <span className={cn("tabular font-bold", tv ? "text-4xl" : "text-2xl")}>
          {formatPercent(percentage)}
        </span>
        <span className={cn("text-content-secondary", tv ? "text-xl" : "text-sm")}>
          {remaining > 0 ? `faltam ${money(remaining)}` : "meta batida"}
        </span>
      </div>

      <div
        role="progressbar"
        aria-valuenow={Math.round(percentage)}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label="Progresso da meta"
        className={cn("bg-surface-2 w-full overflow-hidden rounded-full", tv ? "h-6" : "h-3")}
      >
        <div
          className="from-brand to-brand-strong h-full rounded-full bg-gradient-to-r transition-[width] duration-700 ease-out"
          style={{ width: `${Math.min(percentage, 100)}%` }}
        />
      </div>

      <div
        className={cn("text-content-secondary flex justify-between", tv ? "text-lg" : "text-xs")}
      >
        <span className="tabular">{money(achievedCents)}</span>
        <span className="tabular">{money(targetCents)}</span>
      </div>
    </div>
  );
}
