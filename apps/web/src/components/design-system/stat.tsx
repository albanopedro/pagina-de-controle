import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

/**
 * Métrica em destaque.
 *
 * `density` é a única diferença entre o desktop e a TV: a mesma métrica lida a
 * 60 cm e a 5 metros. Duplicar o componente por tamanho envelheceria mal.
 */
const value = cva("tabular font-bold tracking-tight leading-none", {
  variants: {
    density: {
      desktop: "text-[length:var(--text-metric-md)]",
      tv: "text-[length:var(--text-metric-tv-md)]",
    },
    size: { sm: "", md: "", lg: "" },
    tone: {
      default: "text-content-primary",
      brand: "text-brand",
      positive: "text-positive",
      negative: "text-negative",
    },
  },
  compoundVariants: [
    { density: "desktop", size: "sm", class: "text-[length:var(--text-metric-sm)]" },
    { density: "desktop", size: "lg", class: "text-[length:var(--text-metric-lg)]" },
    { density: "tv", size: "sm", class: "text-[length:var(--text-metric-tv-sm)]" },
    { density: "tv", size: "lg", class: "text-[length:var(--text-metric-tv-lg)]" },
  ],
  defaultVariants: { density: "desktop", size: "md", tone: "default" },
});

const label = cva("font-medium uppercase tracking-[0.14em] text-content-secondary", {
  variants: {
    density: { desktop: "text-xs", tv: "text-lg" },
  },
  defaultVariants: { density: "desktop" },
});

export type StatProps = VariantProps<typeof value> & {
  label: string;
  value: string;
  hint?: React.ReactNode;
  icon?: React.ReactNode;
  className?: string;
};

export function Stat({
  label: labelText,
  value: valueText,
  hint,
  icon,
  density,
  size,
  tone,
  className,
}: StatProps) {
  return (
    <div data-testid="stat" data-label={labelText} className={cn("flex flex-col gap-2", className)}>
      <div className="flex items-center gap-2">
        {icon}
        <span className={label({ density })}>{labelText}</span>
      </div>
      <span className={value({ density, size, tone })}>{valueText}</span>
      {hint ? <div className="text-content-secondary text-sm">{hint}</div> : null}
    </div>
  );
}
