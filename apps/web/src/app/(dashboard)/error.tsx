"use client";

import { AlertTriangle, RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";

/**
 * O que aparece quando uma tela do painel falha.
 *
 * Existe porque a falha mais provável nesta instalação não é um defeito: é o
 * serviço de dados não estar no ar. Sem esta tela, o Next mostra um texto em
 * inglês sobre "server-side exception" com um código de digest — que não diz a
 * ninguém o que fazer, e que quem usa o painel não tem como interpretar.
 *
 * O texto assume o cenário provável e dá a ação concreta, em vez de descrever
 * o erro técnico. Quem quiser o detalhe encontra no log do terminal.
 */
export default function ErroDoPainel({ error }: { error: Error & { digest?: string } }) {
  const [tentando, setTentando] = useState(false);

  useEffect(() => {
    // O console do navegador é onde alguém que saiba procurar vai olhar.
    console.error("Falha ao carregar a tela:", error);
  }, [error]);

  /**
   * Recarga da página, e não o `reset()` que o Next entrega.
   *
   * O `reset()` remonta o segmento no cliente contando com o cache do router,
   * e a falha aqui é sempre do lado do servidor: a busca de dados não chegou na
   * API. Recarregar refaz o pedido do zero, sem depender de o cache do router
   * ter sido invalidado — é o mesmo "feche e abra outra vez" que o texto ao
   * lado sugere, sem precisar fechar nada.
   *
   * Verificado com a API derrubada e religada: a tela volta a carregar.
   */
  const tentarDeNovo = () => {
    setTentando(true);
    window.location.reload();
  };

  return (
    <div className="flex min-h-0 flex-1 items-center justify-center p-6">
      <div className="border-border-subtle bg-surface-1 w-full max-w-lg space-y-5 rounded-xl border p-8 text-center">
        <span className="bg-warning/10 text-warning mx-auto flex size-14 items-center justify-center rounded-2xl">
          <AlertTriangle className="size-7" aria-hidden />
        </span>

        <div className="space-y-2">
          <h1 className="text-xl font-bold">Não consegui carregar os dados</h1>
          <p className="text-content-secondary text-sm">
            Quase sempre é o serviço de dados que ainda não subiu ou parou. Espere alguns segundos e
            tente de novo — se continuar, feche o atalho do painel e abra outra vez.
          </p>
        </div>

        <button
          type="button"
          onClick={tentarDeNovo}
          disabled={tentando}
          className="bg-brand text-surface-0 inline-flex items-center gap-2 rounded-lg px-5 py-2.5 text-sm font-semibold transition-opacity hover:opacity-90 disabled:opacity-60"
        >
          <RefreshCw className={`size-4 ${tentando ? "animate-spin" : ""}`} aria-hidden />
          {tentando ? "Tentando…" : "Tentar de novo"}
        </button>

        {error.digest ? (
          <p className="text-content-tertiary text-xs">
            Código para diagnóstico: <span className="tabular">{error.digest}</span>
          </p>
        ) : null}
      </div>
    </div>
  );
}
