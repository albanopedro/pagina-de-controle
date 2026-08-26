import { callApi } from "@/lib/api-client";

/**
 * Ponte para o OAuth do marketplace.
 *
 * Existe porque o cookie de sessão pertence à origem do app web: um redirect
 * direto para a API chegaria sem autenticação. Aqui a sessão é lida no servidor,
 * repassada como bearer, e o navegador segue para o marketplace.
 *
 * `Response.redirect` em vez do `redirect()` do Next: o destino é externo, e o
 * helper tipado só aceita rotas da própria aplicação.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ provider: string }> },
): Promise<Response> {
  const { provider } = await params;
  const { url } = await callApi<{ url: string }>(`/oauth/${provider}/authorize`);

  return Response.redirect(url, 302);
}
