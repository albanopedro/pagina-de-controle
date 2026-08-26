"use client";

import { useCallback, useEffect, useRef } from "react";

/**
 * Toque de caixa registradora ao receber uma venda.
 *
 * Sintetizado com a Web Audio API em vez de um arquivo de áudio: um acorde de
 * duas notas resolve, e evita carregar um asset binário a cada boot de TV —
 * além de não depender de rede numa tela que precisa sobreviver a queda de
 * conexão.
 *
 * Navegadores bloqueiam áudio antes de qualquer interação do usuário. Numa TV
 * em quiosque ninguém clica, então o som é desligado por padrão e o contexto só
 * é criado quando alguém liga de fato.
 *
 * **A identidade do retorno é estável** — `useCallback` com `[enabled]`, e não
 * um closure novo a cada render. Quem consome coloca esta função num array de
 * dependências de efeito; com identidade instável, o efeito refazia a cada
 * render da TV (o relógio re-renderiza a cada segundo), tocando o acorde uma
 * vez por segundo e reiniciando o temporizador do destaque antes que ele
 * disparasse.
 */
export function useSaleSound(enabled: boolean): (() => void) | undefined {
  const contextRef = useRef<AudioContext | undefined>(undefined);

  useEffect(() => {
    if (!enabled) return;

    return () => {
      void contextRef.current?.close();
      contextRef.current = undefined;
    };
  }, [enabled]);

  const play = useCallback(() => {
    try {
      contextRef.current ??= new AudioContext();
      const audio = contextRef.current;

      // Um contexto criado antes da interação nasce suspenso.
      if (audio.state === "suspended") void audio.resume();

      playChime(audio, 880, 0);
      playChime(audio, 1_320, 0.09);
    } catch {
      // Áudio indisponível não pode derrubar a dashboard.
    }
  }, []);

  return enabled ? play : undefined;
}

function playChime(audio: AudioContext, frequency: number, delaySeconds: number): void {
  const start = audio.currentTime + delaySeconds;
  const oscillator = audio.createOscillator();
  const gain = audio.createGain();

  oscillator.type = "sine";
  oscillator.frequency.value = frequency;

  // Ataque curto e decaimento exponencial: soa como sino, não como bipe.
  gain.gain.setValueAtTime(0, start);
  gain.gain.linearRampToValueAtTime(0.18, start + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.35);

  oscillator.connect(gain);
  gain.connect(audio.destination);

  oscillator.start(start);
  oscillator.stop(start + 0.4);
  // Sem isto, cada venda deixa um nó vivo no grafo de áudio — em 24h de TV,
  // são milhares.
  oscillator.onended = () => {
    oscillator.disconnect();
    gain.disconnect();
  };
}
