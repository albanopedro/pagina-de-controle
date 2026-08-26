"use server";

import { revalidatePath } from "next/cache";
import { callApi } from "@/lib/api-client";

export async function disconnectMarketplace(formData: FormData): Promise<void> {
  const id = String(formData.get("connectionId") ?? "");
  if (!id) return;

  await callApi(`/connections/${id}`, { method: "DELETE" });
  revalidatePath("/settings/integrations");
}
