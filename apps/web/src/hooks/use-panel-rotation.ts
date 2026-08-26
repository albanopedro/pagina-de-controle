"use client";

import { useEffect, useState } from "react";

/**
 * Alterna entre painéis em intervalo fixo.
 *
 * Numa TV não existe rolagem nem clique: o que não cabe na tela precisa vir até
 * o espectador. A rotação para quando há só um painel, para não recriar um
 * temporizador que nunca faz nada.
 */
export function usePanelRotation(panelCount: number, intervalMs = 20_000): number {
  const [step, setStep] = useState(0);

  useEffect(() => {
    if (panelCount <= 1) return;

    const id = setInterval(() => setStep((current) => current + 1), intervalMs);
    return () => clearInterval(id);
  }, [panelCount, intervalMs]);

  // Derivado em vez de guardado: quando o número de painéis muda, o índice se
  // ajusta sozinho, sem um `setState` dentro de efeito disparando novo render.
  return panelCount > 0 ? step % panelCount : 0;
}
