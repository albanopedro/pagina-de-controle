"use client";

import { useActionState } from "react";
import { formatMoney } from "@/lib/format";
import { setGoal, type GoalResult, type GoalType } from "./actions";

const INITIAL: GoalResult = { status: "idle" };

/**
 * Cartão de uma meta.
 *
 * É componente de cliente por causa do retorno da ação: um valor que não
 * converte precisa dizer isso na tela, e não recarregar igual como fazia antes.
 */
export function GoalCard({
  title,
  hint,
  type,
  current,
  currency,
}: {
  title: string;
  hint: string;
  type: GoalType;
  current: number | undefined;
  currency: string;
}) {
  const [result, action, pending] = useActionState(setGoal, INITIAL);
  const campo = `target-${type}`;

  return (
    <section className="border-border-subtle bg-surface-1 space-y-4 rounded-xl border p-6">
      <div className="space-y-1">
        <h2 className="font-medium">{title}</h2>
        <p className="text-content-secondary text-sm">{hint}</p>
      </div>

      <p className="text-brand text-3xl font-bold tabular-nums">
        {current === undefined ? "não definida" : formatMoney(current, currency)}
      </p>

      <form action={action} className="space-y-2">
        <input type="hidden" name="type" value={type} />
        <div className="flex items-end gap-3">
          <div className="flex-1 space-y-2">
            <label htmlFor={campo} className="text-content-secondary text-sm">
              Novo valor (R$)
            </label>
            <input
              id={campo}
              name="target"
              required
              inputMode="decimal"
              placeholder="1500,00"
              className="border-border-subtle bg-surface-2 focus:border-brand w-full rounded-lg border px-4 py-2 outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={pending}
            className="bg-brand text-surface-0 rounded-lg px-5 py-2 font-semibold transition-opacity hover:opacity-90 disabled:opacity-60"
          >
            {pending ? "Salvando…" : "Salvar"}
          </button>
        </div>

        {result.status === "error" ? (
          <p className="text-negative text-sm">{result.message}</p>
        ) : null}
        {result.status === "saved" ? <p className="text-positive text-sm">Meta salva.</p> : null}
      </form>
    </section>
  );
}
