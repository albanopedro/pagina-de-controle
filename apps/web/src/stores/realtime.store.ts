"use client";

import {
  emptyContext,
  emptyMetrics,
  type DashboardContext,
  type LiveMetrics,
  type OrderSummary,
} from "@sld/contracts/realtime";
import { create } from "zustand";

export type ConnectionStatus = "connecting" | "online" | "reconnecting" | "offline";

/** Quantas vendas a lista "últimas vendas" mantém em memória. */
const RECENT_LIMIT = 12;

type RealtimeState = {
  status: ConnectionStatus;
  metrics: LiveMetrics;
  context: DashboardContext;
  recentOrders: OrderSummary[];
  /** Quando o último dado chegou. Numa TV offline, é o que dá contexto ao número. */
  lastUpdateAt?: number;
  /** Última venda recebida ao vivo — dispara som e destaque. */
  lastSale?: { order: OrderSummary; at: number };

  setStatus: (status: ConnectionStatus) => void;
  applyTick: (metrics: LiveMetrics, context: DashboardContext) => void;
  applyOrder: (order: OrderSummary, metrics: LiveMetrics, isNew: boolean) => void;
};

export const useRealtimeStore = create<RealtimeState>((set) => ({
  status: "connecting",
  metrics: emptyMetrics(new Date().toISOString().slice(0, 10)),
  context: emptyContext(),
  recentOrders: [],

  setStatus: (status) => set({ status }),

  // O servidor é a fonte da lista: assim uma TV que acabou de conectar já
  // aparece com as últimas vendas, sem esperar a próxima acontecer.
  applyTick: (metrics, context) =>
    set({ metrics, context, recentOrders: metrics.recentOrders, lastUpdateAt: Date.now() }),

  applyOrder: (order, metrics, isNew) =>
    set((state) => ({
      metrics,
      lastUpdateAt: Date.now(),
      // Reprocessamento troca a venda no lugar em vez de duplicar a linha.
      recentOrders: [order, ...state.recentOrders.filter((o) => o.id !== order.id)].slice(
        0,
        RECENT_LIMIT,
      ),
      // Só venda nova celebra: uma atualização de status não merece som.
      ...(isNew ? { lastSale: { order, at: Date.now() } } : {}),
    })),
}));
