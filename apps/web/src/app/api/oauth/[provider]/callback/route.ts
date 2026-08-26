import { redirect } from "next/navigation";
import { callApi } from "@/lib/api-client";

/**
 * Retorno do marketplace.
 *
 * É este o endereço registrado no provedor — no app web, não na API. O motivo é
 * o cookie de sessão: ele pertence a esta origem, e mandar o navegador para a
 * API e de volta fazia a sessão se perder no meio do caminho.
 *
 * Aqui a rota apenas repassa `code` e `state` para a API, que faz a troca e cria
 * a conexão, e devolve o usuário para a tela de integrações.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ provider: string }> },
): Promise<never> {
  const { provider } = await params;
  const query = new URL(request.url).searchParams;

  const error = query.get("error");
  if (error) redirect(`/settings/integrations?error=${encodeURIComponent(error)}`);

  const code = query.get("code");
  const state = query.get("state");
  // A Shopee devolve a loja no próprio retorno e exige o valor na troca do
  // código; os demais canais não mandam nada equivalente.
  const externalAccountId = query.get("shop_id") ?? query.get("main_account_id");
  if (!code || !state) redirect("/settings/integrations?error=callback_incompleto");

  let connected: string;

  try {
    const result = await callApi<{ marketplaceId: string }>(`/oauth/${provider}/exchange`, {
      method: "POST",
      body: { code, state, ...(externalAccountId ? { externalAccountId } : {}) },
    });
    connected = result.marketplaceId.toLowerCase();
  } catch {
    redirect("/settings/integrations?error=falha_na_conexao");
  }

  // Fora do `try`: `redirect()` sinaliza por exceção, e chamá-lo lá dentro
  // faria o próprio `catch` engolir o redirecionamento de sucesso.
  redirect(`/settings/integrations?connected=${connected}`);
}
