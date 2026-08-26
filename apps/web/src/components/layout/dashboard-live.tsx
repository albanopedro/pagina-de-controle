"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { useRealtime } from "@/hooks/use-realtime";
import { useRealtimeStore } from "@/stores/realtime.store";

/**
 * As páginas do painel são Server Components: os números vêm do `callApi` no
 * render e só mudavam com navegação ou F5. Este wrapper usa a mesma conexão
 * de tempo real da TV (`useRealtime`) e, a cada atualização que ela grava no
 * store, refaz o RSC da rota atual — as páginas re-renderizam e repintam os
 * dados, sem perder estado do cliente nem rolagem.
 *
 * Não abre socket próprio. Chegou a abrir: a implementação original conectava
 * de novo, com a mesma configuração, escutando os mesmos três eventos que
 * `useRealtime` já escuta para a TV — duas conexões independentes ao mesmo
 * gateway, e qualquer mudança no contrato de tempo real (um evento novo, um
 * handshake autenticado) precisaria ser feita duas vezes para não divergir.
 * `lastUpdateAt` já é o sinal de "algo mudou" que `useRealtime` atualiza a
 * cada tick e a cada pedido — exatamente o que faltava aqui.
 *
 * O refresh tem teto de frequência: uma rajada de vendas atualiza o store
 * várias vezes em sequência, e refazer o RSC a cada uma seria desperdício.
 * O `metrics.tick` sozinho já cobre o caso de tela ociosa, chegando a cada 30s.
 */
export function DashboardLive({ children }: { children: React.ReactNode }) {
  useRealtime();

  const router = useRouter();
  const lastUpdateAt = useRealtimeStore((state) => state.lastUpdateAt);
  const lastRefreshAt = useRef(0);

  useEffect(() => {
    if (lastUpdateAt === undefined) return;

    const now = Date.now();
    if (now - lastRefreshAt.current < 5_000) return;

    lastRefreshAt.current = now;
    router.refresh();
  }, [lastUpdateAt, router]);

  return <>{children}</>;
}
