"use server";

import { revalidatePath } from "next/cache";
import { callApi } from "@/lib/api-client";

export const GOAL_TYPES = ["DAILY", "WEEKLY", "MONTHLY", "QUARTERLY"] as const;
export type GoalType = (typeof GOAL_TYPES)[number];

export type GoalResult =
  { status: "idle" } | { status: "saved" } | { status: "error"; message: string };

/**
 * Aceita "1500", "1.500,00" ou "1500,50" e converte para centavos.
 *
 * O usuário digita em reais; o servidor só trabalha com inteiro. Fazer a
 * conversão aqui evita que um decimal atravesse a fronteira e chegue arredondado.
 */
function toCents(raw: string): number | undefined {
  const normalized = raw.trim().replace(/\./g, "").replace(",", ".");
  const value = Number(normalized);

  if (!Number.isFinite(value) || value <= 0) return undefined;
  return Math.round(value * 100);
}

/**
 * Grava a meta de um horizonte.
 *
 * Uma ação para os quatro, e não uma por tipo: o Monitor Geral exibe metas
 * diária, semanal, mensal e de 90 dias, e enquanto só existiam `setDailyGoal` e
 * `setMonthlyGoal` dois desses cartões diziam "meta não definida" **sem
 * nenhuma tela capaz de defini-los** — um beco justamente para quem seguiu o
 * "defina uma meta em Metas" que o painel manda.
 *
 * Devolve resultado em vez de `void`: antes, um valor que não convertia fazia a
 * ação retornar calada, e a tela recarregava igual, sem dizer o que houve.
 */
export async function setGoal(_previous: GoalResult, formData: FormData): Promise<GoalResult> {
  const type = String(formData.get("type") ?? "");
  if (!GOAL_TYPES.includes(type as GoalType)) {
    return { status: "error", message: "Tipo de meta desconhecido." };
  }

  const targetCents = toCents(String(formData.get("target") ?? ""));
  if (!targetCents) {
    return { status: "error", message: "Informe um valor maior que zero, como 1500,00." };
  }

  try {
    await callApi("/goals", { method: "PUT", body: { targetCents, type } });
  } catch (erro) {
    console.error("Falha ao gravar meta:", erro);
    return { status: "error", message: "Não foi possível salvar agora. Tente de novo." };
  }

  revalidatePath("/goals");
  return { status: "saved" };
}
