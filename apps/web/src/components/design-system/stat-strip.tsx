import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

/**
 * Faixa de métricas secundárias.
 *
 * Existe porque `Stat` na densidade de TV é grande de propósito — e um card que
 * já carrega um número gigante não tem largura para dois `Stat` lado a lado sem
 * cortar o valor. Aqui o rótulo fica na mesma linha do número, o que cabe em
 * qualquer largura e continua legível a distância.
 */
const item = cva("flex items-baseline justify-between gap-4 whitespace-nowrap", {
  variants: {
    density: {
      desktop: "text-sm",
      tv: "text-2xl",
    },
  },
  defaultVariants: { density: "desktop" },
});

const number = cva("tabular font-bold text-content-primary", {
  variants: {
    density: {
      desktop: "text-base",
      tv: "text-3xl",
    },
  },
  defaultVariants: { density: "desktop" },
});

export type StatStripItem = {
  label: string;
  value: string;
};

export function StatStrip({
  items,
  density,
  columns = 1,
  className,
}: VariantProps<typeof item> & {
  items: StatStripItem[];
  /** Uma coluna alinha rótulo à esquerda e valor à direita — cabe em card
   *  estreito. Duas colunas só quando houver largura de sobra. */
  columns?: 1 | 2;
  className?: string;
}) {
  return (
    <dl
      className={cn(
        "grid items-baseline gap-x-8 gap-y-2",
        columns === 2 ? "grid-cols-2" : "grid-cols-1",
        className,
      )}
    >
      {items.map((entry) => (
        <div key={entry.label} className={item({ density })}>
          <dt className="text-content-secondary tracking-[0.12em] uppercase">{entry.label}</dt>
          <dd className={number({ density })}>{entry.value}</dd>
        </div>
      ))}
    </dl>
  );
}
