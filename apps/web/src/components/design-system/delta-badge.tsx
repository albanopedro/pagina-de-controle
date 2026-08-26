import { ArrowDownRight, ArrowRight, ArrowUpRight } from "lucide-react";
import { formatDelta } from "@/lib/format";
import { cn } from "@/lib/utils";

export type Direction = "up" | "down" | "flat";

const TONE = {
  up: { className: "text-positive bg-positive/10", Icon: ArrowUpRight },
  down: { className: "text-negative bg-negative/10", Icon: ArrowDownRight },
  flat: { className: "text-content-secondary bg-muted", Icon: ArrowRight },
} as const;

/**
 * Variação sobre um período anterior.
 *
 * Sempre carrega seta **e** sinal: cor sozinha não comunica para daltônicos nem
 * numa TV com calibração ruim.
 */
export function DeltaBadge({
  direction,
  changePercent,
  label,
  className,
}: {
  direction: Direction;
  changePercent: number | undefined;
  label?: string;
  className?: string;
}) {
  const { className: tone, Icon } = TONE[direction];

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-sm font-semibold",
        tone,
        className,
      )}
    >
      <Icon className="size-4" aria-hidden />
      <span className="tabular">
        {changePercent === undefined ? "sem base" : formatDelta(changePercent)}
      </span>
      {label ? <span className="text-content-secondary font-normal">{label}</span> : null}
    </span>
  );
}
