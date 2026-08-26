"use server";

import { revalidatePath } from "next/cache";
import { callApi } from "@/lib/api-client";

export type CredentialResult =
  | { status: "idle" }
  | { status: "saved"; marketplaceId: string }
  | { status: "error"; message: string };

/**
 * Grava a aplicação que a empresa registrou no marketplace.
 *
 * O segredo só trafega nesta direção: nenhuma rota o devolve, nem mascarado.
 * Trocar exige digitar de novo.
 */
export async function saveCredentials(
  _previous: CredentialResult,
  formData: FormData,
): Promise<CredentialResult> {
  const marketplaceId = String(formData.get("marketplaceId") ?? "");
  const clientId = String(formData.get("clientId") ?? "").trim();
  const clientSecret = String(formData.get("clientSecret") ?? "").trim();

  if (!marketplaceId || !clientId || !clientSecret) {
    return { status: "error", message: "Preencha o Client ID e o Client Secret." };
  }

  try {
    await callApi(`/marketplace-credentials/${marketplaceId.toLowerCase().replace(/_/g, "-")}`, {
      method: "PUT",
      body: { clientId, clientSecret },
    });

    revalidatePath("/settings/integrations");
    return { status: "saved", marketplaceId };
  } catch (erro) {
    // A mensagem devolvida é curta de propósito; o motivo real fica no log do
    // servidor. Sem isto, uma falha de gravação era indiagnosticável: a tela
    // dizia "confira os valores" mesmo quando o problema era a API fora.
    console.error("Falha ao gravar credenciais de marketplace:", erro);
    return { status: "error", message: "Não foi possível salvar. Confira os valores." };
  }
}

/**
 * Remove a credencial própria da empresa.
 *
 * Devolve resultado em vez de `void`, e trata a falha. Antes ela deixava a
 * exceção subir: um erro da API derrubava a página inteira na tela de "não
 * consegui carregar os dados", quando o que falhou foi só este botão.
 *
 * Remover devolve a empresa para a aplicação da plataforma, se houver. As
 * contas já conectadas continuam existindo, mas param de renovar.
 */
export async function removeCredentials(
  _previous: CredentialResult,
  formData: FormData,
): Promise<CredentialResult> {
  const marketplaceId = String(formData.get("marketplaceId") ?? "");
  if (!marketplaceId) {
    return { status: "error", message: "Não identifiquei o marketplace." };
  }

  try {
    await callApi(`/marketplace-credentials/${marketplaceId.toLowerCase().replace(/_/g, "-")}`, {
      method: "DELETE",
    });

    revalidatePath("/settings/integrations");
    return { status: "idle" };
  } catch (erro) {
    console.error("Falha ao remover credenciais de marketplace:", erro);
    return { status: "error", message: "Não foi possível remover agora. Tente de novo." };
  }
}
