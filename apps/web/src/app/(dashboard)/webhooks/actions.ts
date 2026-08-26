"use server";

import { revalidatePath } from "next/cache";
import { callApi } from "@/lib/api-client";

export async function reprocessWebhookEvent(formData: FormData): Promise<void> {
  const id = String(formData.get("eventId") ?? "");
  if (!id) return;

  await callApi(`/webhook-events/${id}/reprocess`, { method: "POST" });
  revalidatePath("/webhooks");
}
