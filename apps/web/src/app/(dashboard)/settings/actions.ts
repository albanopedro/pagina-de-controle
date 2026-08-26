"use server";

import { revalidatePath } from "next/cache";
import { callApi } from "@/lib/api-client";

export type SettingsResult =
  { status: "idle" } | { status: "saved" } | { status: "error"; message: string };

export async function saveSettings(
  _previous: SettingsResult,
  formData: FormData,
): Promise<SettingsResult> {
  const body = {
    name: String(formData.get("name") ?? "").trim(),
    timezone: String(formData.get("timezone") ?? ""),
    currency: String(formData.get("currency") ?? "BRL"),
    saleSound: formData.get("saleSound") === "on",
    panelRotationSeconds: Number(formData.get("panelRotationSeconds") ?? 20),
  };

  try {
    await callApi("/settings", { method: "PUT", body });

    // O fuso muda o recorte de "hoje" em todas as telas — nenhuma pode ficar
    // com o valor anterior em cache.
    revalidatePath("/", "layout");
    return { status: "saved" };
  } catch {
    return { status: "error", message: "Não foi possível salvar. Confira os campos." };
  }
}
