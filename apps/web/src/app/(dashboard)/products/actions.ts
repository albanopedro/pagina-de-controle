"use server";

import { revalidatePath } from "next/cache";
import { callApi } from "@/lib/api-client";

export type SyncResult =
  { status: "idle" } | { status: "done"; created: number; updated: number } | { status: "error" };

export async function syncProducts(): Promise<SyncResult> {
  try {
    const result = await callApi<{ created: number; updated: number }>("/products/sync", {
      method: "POST",
    });

    revalidatePath("/products");
    return { status: "done", ...result };
  } catch {
    return { status: "error" };
  }
}
