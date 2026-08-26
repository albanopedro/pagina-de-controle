import { cn } from "@/lib/utils";
import { formatMoney, formatPercent } from "@/lib/format";

/**
 * Peças do Monitor Geral.
 *
 * O painel é denso de propósito: é uma tela para ser lida de relance, várias
 * vezes por dia, sem rolagem. Isso puxa decisões que o resto do produto não
 * toma — moldura mais escura, número maior que rótulo, e progresso sempre
 * acompanhado do valor absoluto, porque "43%" sozinho não diz se falta muito.
 */

/** Sem dado, e honesto sobre isso. */
export function SemDado({ nota }: { nota?: string }) {
  return (
    <span className="text-content-tertiary" title={nota ?? "Sem fonte de dados"}>
      —
    </span>
  );
}

export function Painel({
  children,
  className,
  accent,
}: {
  children: React.ReactNode;
  className?: string;
  /** Cor da borda superior, quando o painel representa um canal. */
  accent?: string;
}) {
  return (
    <section
      className={cn(
        "bg-surface-1 border-border-subtle flex min-h-0 flex-col overflow-hidden rounded-xl border",
        "p-[var(--m-padding)]",
        className,
      )}
      style={accent ? { borderTopColor: accent, borderTopWidth: 3 } : undefined}
    >
      {children}
    </section>
  );
}

export function TituloSecao({ children }: { children: React.ReactNode }) {
  return (
    <h2 className="text-content-secondary mb-[var(--m-gap)] text-[length:var(--m-rotulo)] font-semibold tracking-[0.14em] uppercase">
      {children}
    </h2>
  );
}

/** Cartão de indicador da faixa superior. */
export function Indicador({
  rotulo,
  valor,
  apoio,
  tom = "brand",
  icone,
}: {
  rotulo: string;
  valor: React.ReactNode;
  apoio?: React.ReactNode;
  tom?: "brand" | "positive" | "info" | "accent";
  icone: React.ReactNode;
}) {
  const cor = {
    brand: "text-brand bg-brand/10",
    positive: "text-positive bg-positive/10",
    info: "text-info bg-info/10",
    accent: "text-chart-3 bg-chart-3/10",
  }[tom];

  return (
    <Painel className="flex-row items-center gap-[var(--m-gap)]">
      <span
        className={cn("flex shrink-0 items-center justify-center rounded-xl", cor)}
        style={{ width: "var(--m-icone)", height: "var(--m-icone)" }}
      >
        {icone}
      </span>
      <div className="min-w-0">
        <p className="text-content-secondary text-[length:var(--m-rotulo)] font-semibold tracking-[0.12em] uppercase">
          {rotulo}
        </p>
        <p className="tabular text-[length:var(--m-destaque)] leading-tight font-bold">{valor}</p>
        {apoio ? (
          <p className="text-content-tertiary text-[length:var(--m-apoio)]">{apoio}</p>
        ) : null}
      </div>
    </Painel>
  );
}

/**
 * Anel de progresso.
 *
 * SVG e não biblioteca de gráfico: é um arco, e trazer o Recharts para desenhar
 * um círculo custaria mais bytes que o painel inteiro.
 */
export function Anel({ percentual }: { percentual: number }) {
  const limitado = Math.max(0, Math.min(percentual, 100));
  const raio = 22;
  const volta = 2 * Math.PI * raio;

  return (
    <span
      className="relative flex shrink-0 items-center justify-center"
      style={{ width: "calc(var(--m-icone) * 1.35)", height: "calc(var(--m-icone) * 1.35)" }}
    >
      <svg viewBox="0 0 56 56" className="size-full -rotate-90">
        <circle
          cx="28"
          cy="28"
          r={raio}
          fill="none"
          stroke="var(--color-surface-2)"
          strokeWidth="6"
        />
        <circle
          cx="28"
          cy="28"
          r={raio}
          fill="none"
          stroke="var(--color-positive)"
          strokeWidth="6"
          strokeLinecap="round"
          strokeDasharray={`${(limitado / 100) * volta} ${volta}`}
        />
      </svg>
      <span className="tabular absolute text-[length:var(--m-rotulo)] font-bold">
        {Math.round(percentual)}%
      </span>
    </span>
  );
}

/** Barra de progresso com o valor absoluto ao lado — 43% sozinho não situa. */
export function Progresso({
  achievedCents,
  targetCents,
  cor,
  currency,
}: {
  achievedCents: number;
  targetCents: number | null;
  cor: string;
  currency: string;
}) {
  const percentual = targetCents && targetCents > 0 ? (achievedCents / targetCents) * 100 : 0;

  return (
    <div className="space-y-1.5">
      <div className="bg-surface-2 h-1.5 w-full overflow-hidden rounded-full">
        <div
          className="h-full rounded-full transition-[width] duration-700"
          style={{ width: `${Math.min(percentual, 100)}%`, background: cor }}
        />
      </div>
      <div className="flex items-baseline justify-between gap-3 text-[length:var(--m-apoio)]">
        <span className="tabular font-semibold" style={{ color: cor }}>
          {formatMoney(achievedCents, currency)}
        </span>
        <span className="tabular text-content-secondary">
          {targetCents && targetCents > 0 ? formatPercent(percentual) : "meta não definida"}
        </span>
      </div>
    </div>
  );
}

/** Métrica pequena dentro do cartão de canal. */
export function Celula({
  rotulo,
  valor,
  tom,
}: {
  rotulo: string;
  valor: React.ReactNode;
  tom?: string;
}) {
  return (
    // `min-w-0` nos dois níveis: numa grade, a largura mínima padrão de um item
    // é o conteúdo dele, então a célula se recusava a encolher e o valor
    // transbordava para fora do cartão em vez de truncar. Aparecia assim que
    // três canais dividiam a faixa — "R$ 35,98" saía cortado pela borda.
    <div className="bg-surface-2/60 border-border-subtle flex min-w-0 flex-col gap-0.5 rounded-lg border p-[calc(var(--m-padding)*0.55)]">
      <span className="text-content-tertiary truncate text-[length:var(--m-rotulo)] font-medium tracking-wider uppercase">
        {rotulo}
      </span>
      {/* O rótulo trunca; o valor **nunca**. Um "R$ …" no lugar do faturamento
          é pior do que um rótulo pela metade: quem olha o painel está aqui
          justamente pelo número. */}
      <span className={cn("tabular text-[length:var(--m-numero)] font-bold", tom)}>{valor}</span>
    </div>
  );
}
