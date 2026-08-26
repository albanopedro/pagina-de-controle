"use client";

import { useState, useTransition } from "react";
import { syncProducts, type SyncResult } from "./actions";

/**
 * Sincronização sob demanda.
 *
 * Um botão, e não só o agendador, porque quem acabou de mexer no anúncio quer
 * conferir agora — esperar o próximo ciclo para saber se funcionou é o tipo de
 * espera que faz o usuário duvidar da ferramenta.
 */
export function SyncProductsButton() {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<SyncResult>({ status: "idle" });

  return (
    <div className="flex items-center gap-3">
      {result.status === "done" ? (
        <span className="text-content-secondary text-sm">
          {result.created + result.updated === 0
            ? "Nada para sincronizar"
            : `${result.created} novos · ${result.updated} atualizados`}
        </span>
      ) : null}
      {result.status === "error" ? (
        <span className="text-negative text-sm">Falhou. Tente de novo.</span>
      ) : null}

      <button
        type="button"
        disabled={pending}
        onClick={() => start(async () => setResult(await syncProducts()))}
        className="border-border-subtle text-content-secondary hover:text-content-primary rounded-lg border px-4 py-2 text-sm transition-colors disabled:opacity-50"
      >
        {pending ? "Sincronizando…" : "Sincronizar catálogo"}
      </button>
    </div>
  );
}
