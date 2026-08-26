import type { DashboardContext, LiveMetrics } from "@sld/contracts/realtime";
import {
  BarChart3,
  CalendarDays,
  ClipboardList,
  Flag,
  Receipt,
  Rocket,
  Target,
  Trophy,
} from "lucide-react";
import { callApi } from "@/lib/api-client";
import { getCompany } from "@/lib/company";
import { formatInteger, formatMoney } from "@/lib/format";
import { canaisVisiveis, MARKETPLACE_LABEL } from "@/lib/marketplace";
import { Anel, Celula, Indicador, Painel, Progresso, SemDado, TituloSecao } from "./panels";
import { SalesChart, type SalesPoint } from "./sales-chart";

export const dynamic = "force-dynamic";
export const metadata = { title: "Monitor Geral · Sales Live Dashboard" };

type SalesDay = { date: string; totalCents: number; byMarketplaceCents: Record<string, number> };

type MonitorState = {
  metrics: LiveMetrics;
  context: DashboardContext;
  history: {
    days: SalesDay[];
    averageCents: number;
    best: { date: string; cents: number } | null;
    worst: { date: string; cents: number } | null;
  };
};

/** Cores dos canais, iguais às do gráfico. */
const COR: Record<string, string> = {
  MERCADO_LIVRE: "var(--color-chart-2)",
  SHOPEE: "var(--color-chart-1)",
  FAKE: "var(--color-chart-4)",
};

const COR_PADRAO = "var(--color-chart-5)";

const COR_META = {
  daily: "var(--color-chart-2)",
  weekly: "var(--color-positive)",
  monthly: "var(--color-info)",
  quarterly: "var(--color-chart-3)",
} as const;

/**
 * Monitor Geral.
 *
 * Uma tela só, sem rolagem, para ficar aberta o dia inteiro. A densidade é o
 * ponto: quem olha de relance precisa ver se o dia está no ritmo antes de
 * decidir qualquer coisa.
 *
 * **Campos sem fonte aparecem como "—", nunca como zero.** Visitas, cliques e
 * conversão viriam das APIs de tráfego do Mercado Livre e da Shopee, que este
 * sistema ainda não integra — ele ingere pedidos. Num painel que orienta
 * decisão, número inventado é pior que espaço vazio: zero em "conversão" leria
 * como catástrofe, e uma taxa fabricada leria como verdade.
 */
export default async function MonitorPage() {
  const company = await getCompany();
  const { metrics, context, history } = await callApi<MonitorState>("/dashboard/monitor");
  const { currency } = company;

  const agora = new Date();
  const data = new Intl.DateTimeFormat("pt-BR", { timeZone: company.timezone }).format(agora);
  const hora = new Intl.DateTimeFormat("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: company.timezone,
  }).format(agora);

  const metaDia = context.goals.daily.targetCents;
  const percentualDia = metaDia && metaDia > 0 ? (metrics.revenueCents / metaDia) * 100 : 0;
  const faltamDia = metaDia ? Math.max(metaDia - metrics.revenueCents, 0) : null;

  const canais = canaisVisiveis(Object.keys(metrics.byMarketplace));

  const pontos: SalesPoint[] = history.days.map((day) => ({
    dia: `${day.date.slice(8, 10)}/${day.date.slice(5, 7)}`,
    "Mercado Livre": day.byMarketplaceCents["MERCADO_LIVRE"] ?? 0,
    Shopee: day.byMarketplaceCents["SHOPEE"] ?? 0,
    Total: day.totalCents,
  }));

  return (
    /**
     * `h-full` mais linhas `auto`/`1fr`: as duas faixas do meio absorvem a
     * sobra, então o painel preenche qualquer altura sem rolar. Fixar alturas
     * resolveria um monitor e erraria todos os outros.
     */
    /**
     * Preenche a tela **só a partir de `xl`**, que é o alvo real: um monitor.
     *
     * Abaixo disso as linhas voltam a ter altura natural e a página rola. A
     * altura fixa era incondicional, e numa janela estreita — ou com um terceiro
     * canal dividindo a faixa — o conteúdo não cabia e era cortado em silêncio:
     * pedidos, unidades e a meta do canal simplesmente saíam da área visível,
     * sem barra de rolagem nem qualquer sinal de que faltava algo.
     *
     * Rolar numa janela pequena é incômodo; esconder número de venda sem avisar
     * é defeito.
     *
     * A condição inclui **altura**, e não só largura: o que falta para o
     * conteúdo caber é espaço vertical. Só o `xl` do Tailwind não resolvia —
     * ele começa exatamente em 1280, então uma janela de 1280×720 entrava no
     * modo "preencher" e voltava a cortar. Exige-se também 800px de altura,
     * abaixo dos quais nenhuma diagramação acomoda estas cinco faixas.
     */
    <div className="monitor-fluido grid gap-[var(--m-gap)] [@media(min-width:1280px)and(min-height:800px)]:h-full [@media(min-width:1280px)and(min-height:800px)]:min-h-0 [@media(min-width:1280px)and(min-height:800px)]:grid-rows-[auto_auto_minmax(0,1.05fr)_minmax(0,1fr)_auto]">
      <header className="border-border-subtle bg-surface-1 flex flex-wrap items-center justify-between gap-[var(--m-gap)] rounded-xl border px-[var(--m-padding)] py-[calc(var(--m-padding)*0.7)]">
        <div className="flex items-center gap-4">
          <span
            className="bg-brand/10 text-brand flex items-center justify-center rounded-xl"
            style={{ width: "calc(var(--m-icone)*1.2)", height: "calc(var(--m-icone)*1.2)" }}
          >
            <Target className="size-[60%]" aria-hidden />
          </span>
          <div>
            <h1 className="text-[length:var(--m-titulo)] font-bold tracking-tight">
              MONITOR GERAL
            </h1>
            <p className="text-content-secondary text-[length:var(--m-rotulo)] tracking-[0.18em] uppercase">
              Acompanhamento diário
            </p>
          </div>
        </div>

        <div className="border-border-subtle flex items-center gap-3 rounded-lg border px-[calc(var(--m-padding)*0.7)] py-[calc(var(--m-padding)*0.35)]">
          <CalendarDays className="text-brand size-[var(--m-texto)]" aria-hidden />
          <div>
            <p className="tabular text-brand text-[length:var(--m-texto)] font-semibold">{data}</p>
            <p className="text-content-tertiary text-[length:var(--m-rotulo)]">
              Atualizado: {hora}
            </p>
          </div>
        </div>

        <div className="text-right">
          <p className="text-[length:var(--m-texto)] font-semibold tracking-[0.14em] uppercase">
            Foco · Disciplina · Ação
          </p>
          <p className="text-content-secondary text-[length:var(--m-apoio)]">
            Pequenas ações, grandes <span className="text-brand font-semibold">resultados!</span>
          </p>
        </div>
      </header>

      <div className="grid gap-[var(--m-gap)] sm:grid-cols-2 xl:grid-cols-4">
        <Indicador
          rotulo="Faturamento total hoje"
          valor={formatMoney(metrics.revenueCents, currency)}
          apoio={metaDia ? `Meta do dia: ${formatMoney(metaDia, currency)}` : "Sem meta definida"}
          icone={<BarChart3 className="size-5" aria-hidden />}
        />

        <Painel className="flex-row items-center gap-[var(--m-gap)]">
          <Anel percentual={percentualDia} />
          <div className="min-w-0">
            <p className="text-content-secondary text-[length:var(--m-rotulo)] font-semibold tracking-[0.12em] uppercase">
              Meta diária
            </p>
            <p className="tabular text-[length:var(--m-destaque)] leading-tight font-bold">
              {metaDia ? formatMoney(metaDia, currency) : <SemDado nota="Meta não definida" />}
            </p>
            <p className="text-content-tertiary text-[length:var(--m-apoio)]">
              {faltamDia !== null ? (
                faltamDia > 0 ? (
                  <>
                    Faltam <span className="text-positive">{formatMoney(faltamDia, currency)}</span>
                  </>
                ) : (
                  <span className="text-positive">Meta batida</span>
                )
              ) : (
                "Defina uma meta em Metas"
              )}
            </p>
          </div>
        </Painel>

        <Indicador
          rotulo="Pedidos totais"
          valor={formatInteger(metrics.orders)}
          apoio={`${formatInteger(metrics.units)} unidades · ${formatInteger(metrics.uniqueBuyers)} compradores`}
          tom="info"
          icone={<Receipt className="size-5" aria-hidden />}
        />

        <Indicador
          rotulo="Ticket médio (hoje)"
          valor={formatMoney(metrics.avgTicketCents, currency)}
          apoio={
            context.forecast.reliable
              ? `Projeção do dia: ${formatMoney(context.forecast.projectedCents, currency)}`
              : "Projeção indisponível — dia recente demais"
          }
          tom="accent"
          icone={<Target className="size-5" aria-hidden />}
        />
      </div>

      <div className="grid min-h-0 gap-[var(--m-gap)] xl:grid-cols-[1fr_1fr_0.9fr]">
        {/* Uma coluna por canal, e não duas fixas.
            A linha tem altura definida pelo grid da página, então um terceiro
            canal — que `canaisVisiveis` admite de propósito — quebrava para uma
            segunda linha e cortava o rodapé de todos os cartões, escondendo
            pedidos e unidades. Vale só no `xl`: em tela estreita duas colunas
            que rolam continuam sendo melhor que quatro espremidas. */}
        <div
          className="xl:[grid-template-columns:repeat(var(--canais),minmax(0,1fr))] grid min-h-0 gap-[var(--m-gap)] sm:grid-cols-2 xl:col-span-2"
          style={{ "--canais": canais.length } as React.CSSProperties}
        >
          {canais.map((marketplaceId) => (
            <CanalCard
              key={marketplaceId}
              marketplaceId={marketplaceId}
              metrics={metrics}
              context={context}
              currency={currency}
            />
          ))}
        </div>

        <Painel className="justify-between gap-[var(--m-gap)]">
          <div className="flex items-center gap-2">
            <Trophy className="text-brand size-[var(--m-texto)]" aria-hidden />
            <TituloSecao>Metas</TituloSecao>
          </div>

          {/* Quatro metas na altura que antes acomodava três: `min-h-0` para os
              itens poderem encolher, e espaçamento pela metade. Sem isto a
              quarta — a de 90 dias — ficava cortada pela borda do painel, e
              cortada em silêncio: nada na tela indicava que faltava algo. */}
          <div className="flex min-h-0 flex-1 flex-col justify-between gap-[calc(var(--m-gap)*0.5)]">
            {(
              [
                ["Meta diária (total)", context.goals.daily, COR_META.daily],
                ["Meta semanal", context.goals.weekly, COR_META.weekly],
                ["Meta mensal", context.goals.monthly, COR_META.monthly],
                ["Meta 90 dias", context.goals.quarterly, COR_META.quarterly],
              ] as const
            ).map(([rotulo, meta, cor]) => (
              <div key={rotulo} className="min-h-0 space-y-1">
                <div className="flex items-baseline justify-between gap-3">
                  <p className="truncate text-[length:var(--m-texto)] font-medium">
                    {rotulo}
                    {meta.periodLabel ? (
                      <span className="text-content-tertiary ml-1.5 text-[length:var(--m-rotulo)]">
                        ({meta.periodLabel})
                      </span>
                    ) : null}
                  </p>
                  <p className="tabular text-content-secondary text-[length:var(--m-apoio)]">
                    {meta.targetCents ? formatMoney(meta.targetCents, currency) : <SemDado />}
                  </p>
                </div>
                <Progresso
                  achievedCents={meta.achievedCents}
                  targetCents={meta.targetCents}
                  cor={cor}
                  currency={currency}
                />
              </div>
            ))}
          </div>
        </Painel>
      </div>

      <div className="grid min-h-0 gap-[var(--m-gap)] xl:grid-cols-[0.85fr_1.4fr_0.75fr]">
        <Painel>
          <TituloSecao>Top 5 produtos mais vendidos</TituloSecao>
          {metrics.topProducts.length === 0 ? (
            <p className="text-content-secondary text-[length:var(--m-apoio)]">
              Nenhuma venda ainda hoje.
            </p>
          ) : (
            <ol className="divide-border-subtle flex flex-1 flex-col justify-around divide-y">
              {metrics.topProducts.slice(0, 5).map((produto, indice) => (
                <li
                  key={produto.key}
                  className="flex items-center gap-3 py-[calc(var(--m-gap)*0.5)]"
                >
                  <span className="bg-brand/10 text-brand tabular flex size-[var(--m-icone)] shrink-0 items-center justify-center rounded-md text-[length:var(--m-rotulo)] font-bold">
                    {indice + 1}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-[length:var(--m-apoio)]">
                    {produto.title}
                  </span>
                  <span className="tabular text-positive shrink-0 text-[length:var(--m-apoio)] font-semibold">
                    {formatMoney(produto.revenueCents, currency)}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </Painel>

        <Painel>
          <TituloSecao>Evolução de vendas (últimos 7 dias)</TituloSecao>
          <div className="grid min-h-0 flex-1 gap-[var(--m-gap)] lg:grid-cols-[1fr_auto]">
            {/* Altura vem do container, não fixa: é o que faz o gráfico crescer
                junto com a tela em vez de deixar uma faixa vazia embaixo. */}
            <div className="min-h-0 min-w-0">
              <SalesChart data={pontos} />
            </div>

            <div className="flex flex-row gap-[var(--m-gap)] lg:w-[clamp(8rem,10vw,16rem)] lg:flex-col lg:justify-between">
              <ResumoJanela
                rotulo="Média diária (7 dias)"
                valor={formatMoney(history.averageCents, currency)}
              />
              <ResumoJanela
                rotulo="Melhor dia"
                tom="text-positive"
                valor={
                  history.best ? (
                    formatMoney(history.best.cents, currency)
                  ) : (
                    <SemDado nota="Sem vendas na janela" />
                  )
                }
              />
              <ResumoJanela
                rotulo="Pior dia"
                tom="text-negative"
                valor={
                  history.worst ? (
                    formatMoney(history.worst.cents, currency)
                  ) : (
                    <SemDado nota="Sem vendas na janela" />
                  )
                }
              />
            </div>
          </div>
        </Painel>

        <Painel className="from-brand/10 justify-between bg-gradient-to-br to-transparent">
          <div>
            <p className="text-content-secondary text-[length:var(--m-titulo)] leading-tight font-bold">
              Constância
            </p>
            <p className="text-content-secondary text-[length:var(--m-titulo)] leading-tight font-bold">
              gera
            </p>
            <p className="text-brand text-[length:var(--m-destaque)] leading-tight font-extrabold">
              RESULTADOS!
            </p>
          </div>

          <ul className="grid grid-cols-2 gap-[var(--m-gap)]">
            {(
              [
                [Target, "Defina", "suas metas"],
                [ClipboardList, "Planeje", "suas ações"],
                [Rocket, "Execute", "com foco"],
                [Flag, "Celebre", "as conquistas"],
              ] as const
            ).map(([Icone, titulo, apoio]) => (
              <li key={titulo} className="flex flex-col items-center gap-1 text-center">
                <Icone className="text-brand size-[var(--m-texto)]" aria-hidden />
                <span className="text-[length:var(--m-apoio)] font-semibold tracking-wide uppercase">
                  {titulo}
                </span>
                <span className="text-content-tertiary text-[length:var(--m-rotulo)]">{apoio}</span>
              </li>
            ))}
          </ul>
        </Painel>
      </div>

      <footer className="border-border-subtle bg-surface-1 flex flex-wrap items-center justify-between gap-[var(--m-gap)] rounded-xl border px-[var(--m-padding)] py-[calc(var(--m-padding)*0.6)]">
        <p className="flex items-center gap-3 text-[length:var(--m-texto)] font-semibold">
          <Rocket className="text-brand size-[var(--m-texto)]" aria-hidden />
          Você está construindo algo grande. <span className="text-brand">Mantenha o ritmo!</span>
        </p>
        <p className="text-content-secondary text-[length:var(--m-apoio)] italic">
          &ldquo;O sucesso é a soma de pequenos esforços, repetidos dia após dia.&rdquo;
        </p>
      </footer>
    </div>
  );
}

function ResumoJanela({
  rotulo,
  valor,
  tom,
}: {
  rotulo: string;
  valor: React.ReactNode;
  tom?: string;
}) {
  return (
    <div className="bg-surface-2/60 border-border-subtle flex flex-1 flex-col justify-center rounded-lg border p-[calc(var(--m-padding)*0.6)]">
      <p className="text-content-tertiary text-[length:var(--m-rotulo)] font-medium tracking-wider uppercase">
        {rotulo}
      </p>
      <p className={`tabular text-[length:var(--m-numero)] font-bold ${tom ?? ""}`}>{valor}</p>
    </div>
  );
}

/**
 * Cartão de um canal.
 *
 * Visitas, cliques e conversão ficam visíveis mas vazios: o layout os prevê, e
 * escondê-los daria a impressão de que o canal não os tem — quando o que falta
 * é a integração com a API de tráfego, não o dado no marketplace.
 */
function CanalCard({
  marketplaceId,
  metrics,
  context,
  currency,
}: {
  marketplaceId: string;
  metrics: LiveMetrics;
  context: DashboardContext;
  currency: string;
}) {
  const canal = metrics.byMarketplace[marketplaceId];
  const meta = context.marketplaceGoalTargetCents[marketplaceId] ?? null;
  const cor = COR[marketplaceId] ?? COR_PADRAO;
  const faturamento = canal?.revenueCents ?? 0;
  const faltam = meta ? Math.max(meta - faturamento, 0) : null;

  return (
    <Painel accent={cor} className="justify-between gap-[var(--m-gap)]">
      {/* Nada aqui pode quebrar linha.
          A faixa tem altura fixa, definida pelo grid da página, e o conteúdo do
          cartão não encolhe: bastou a coluna de metas alargar — o que acontece
          assim que as metas deixam de ser "não definida" — para o título virar
          duas linhas, o selo virar duas, e o rodapé com pedidos e unidades sair
          da área visível. O título trunca, que é perda aceitável; o número de
          venda sumir não é. */}
      <div className="flex items-center justify-between gap-2">
        <h2
          className="min-w-0 truncate text-[length:var(--m-titulo)] font-bold"
          style={{ color: cor }}
          title={MARKETPLACE_LABEL[marketplaceId] ?? marketplaceId}
        >
          {MARKETPLACE_LABEL[marketplaceId] ?? marketplaceId}
        </h2>
        <span className="border-border-subtle text-content-tertiary shrink-0 rounded-full border px-2.5 py-0.5 text-[length:var(--m-rotulo)] font-semibold tracking-wider whitespace-nowrap uppercase">
          Hoje
        </span>
      </div>

      <div className="text-center">
        <p className="text-content-secondary text-[length:var(--m-rotulo)] font-semibold tracking-[0.12em] uppercase">
          Faturamento
        </p>
        <p className="tabular text-[length:var(--m-destaque)] font-bold" style={{ color: cor }}>
          {formatMoney(faturamento, currency)}
        </p>
      </div>

      <div className="grid grid-cols-3 gap-[calc(var(--m-gap)*0.6)]">
        <Celula rotulo="Visitas" valor={<SemDado nota="Requer a API de tráfego do canal" />} />
        <Celula rotulo="Pedidos" valor={formatInteger(canal?.orders ?? 0)} />
        <Celula rotulo="Unidades" valor={formatInteger(canal?.units ?? 0)} />
        <Celula rotulo="Cliques" valor={<SemDado nota="Requer a API de tráfego do canal" />} />
        <Celula
          rotulo="Conversão"
          valor={<SemDado nota="Depende de visitas, que ainda não são coletadas" />}
        />
        <Celula rotulo="Ticket médio" valor={formatMoney(canal?.avgTicketCents ?? 0, currency)} />
      </div>

      <div className="border-border-subtle space-y-2 border-t pt-[calc(var(--m-gap)*0.8)]">
        <div className="flex items-baseline justify-between gap-3 text-[length:var(--m-apoio)]">
          <span className="text-content-secondary">Meta diária</span>
          <span className="tabular font-semibold">
            {meta ? formatMoney(meta, currency) : <SemDado nota="Meta do canal não definida" />}
          </span>
        </div>
        <Progresso achievedCents={faturamento} targetCents={meta} cor={cor} currency={currency} />
        {faltam !== null ? (
          <p className="text-content-tertiary text-[length:var(--m-apoio)]">
            {faltam > 0 ? `Faltam ${formatMoney(faltam, currency)}` : "Meta batida"}
          </p>
        ) : null}
      </div>
    </Painel>
  );
}
