"use client";

import {
  REALTIME_EVENT,
  type MetricsTickPayload,
  type OrderEventPayload,
} from "@sld/contracts/realtime";
import { useEffect } from "react";
import { io, type Socket } from "socket.io-client";
import { clientEnv } from "@/lib/env.client";
import { useRealtimeStore } from "@/stores/realtime.store";

/**
 * Conecta ao gateway e mantém o store atualizado.
 *
 * Sem token no handshake: não há login nem token de dispositivo. O gateway
 * coloca a conexão na sala da empresa da instalação, que é sempre a mesma.
 *
 * A reconexão fica a cargo do Socket.IO, com teto de 10s e sem limite de
 * tentativas: uma TV precisa voltar sozinha depois de queda de energia ou
 * deploy, sem ninguém para apertar F5.
 *
 * Ao reconectar, o servidor manda o estado completo — o cliente não tenta
 * reproduzir os eventos perdidos, converge por estado.
 */
export function useRealtime(): void {
  const setStatus = useRealtimeStore((state) => state.setStatus);
  const applyTick = useRealtimeStore((state) => state.applyTick);
  const applyOrder = useRealtimeStore((state) => state.applyOrder);

  useEffect(() => {
    const socket: Socket = io(clientEnv.NEXT_PUBLIC_SOCKET_URL, {
      transports: ["websocket"],
      reconnection: true,
      reconnectionDelay: 500,
      reconnectionDelayMax: 10_000,
      reconnectionAttempts: Infinity,
    });

    socket.on("connect", () => setStatus("online"));
    socket.io.on("reconnect_attempt", () => setStatus("reconnecting"));
    socket.on("disconnect", () => setStatus("offline"));
    socket.on("connect_error", () => setStatus("reconnecting"));

    socket.on(REALTIME_EVENT.MetricsTick, (payload: MetricsTickPayload) => {
      applyTick(payload.metrics, payload.context);
    });

    socket.on(REALTIME_EVENT.OrderCreated, (payload: OrderEventPayload) => {
      applyOrder(payload.order, payload.metrics, true);
    });

    socket.on(REALTIME_EVENT.OrderUpdated, (payload: OrderEventPayload) => {
      applyOrder(payload.order, payload.metrics, false);
    });

    return () => {
      socket.removeAllListeners();
      socket.disconnect();
    };
  }, [setStatus, applyTick, applyOrder]);
}
