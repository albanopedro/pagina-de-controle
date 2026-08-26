import { callApi } from "@/lib/api-client";
import { getCompany } from "@/lib/company";
import type { GoalType } from "./actions";
import { GoalCard } from "./goal-card";

export const dynamic = "force-dynamic";

type Goal = {
  id: string;
  type: GoalType;
  targetCents: number;
  period: string;
};

/**
 * Os quatro horizontes que o Monitor Geral exibe.
 *
 * A lista vive aqui e é a mesma que o painel lê: enquanto esta tela oferecia só
 * diária e mensal, o Monitor mostrava "meta não definida" em semanal e 90 dias
 * sem que existisse qualquer lugar para defini-las.
 */
const CARTOES: { type: GoalType; title: string; hint: string }[] = [
  {
    type: "DAILY",
    title: "Meta do dia",
    hint: "Vale para hoje. Defina de novo amanhã, ou automatize depois.",
  },
  { type: "WEEKLY", title: "Meta da semana", hint: "Vale para a semana corrente." },
  { type: "MONTHLY", title: "Meta do mês", hint: "Vale para o mês corrente." },
  { type: "QUARTERLY", title: "Meta de 90 dias", hint: "Vale para o trimestre corrente." },
];

export default async function GoalsPage() {
  const company = await getCompany();
  const goals = await callApi<Goal[]>("/goals");

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-10">
      <header className="space-y-2">
        <h1 className="text-3xl font-bold tracking-tight">Metas</h1>
        <p className="text-content-secondary">
          As metas aparecem no Monitor Geral e na TV, com o progresso ao vivo. Sem meta do dia
          definida, a TV mostra o ranking de produtos no lugar.
        </p>
      </header>

      <div className="grid gap-6 md:grid-cols-2">
        {CARTOES.map((cartao) => (
          <GoalCard
            key={cartao.type}
            title={cartao.title}
            hint={cartao.hint}
            type={cartao.type}
            current={goals.find((goal) => goal.type === cartao.type)?.targetCents}
            currency={company.currency}
          />
        ))}
      </div>
    </div>
  );
}
