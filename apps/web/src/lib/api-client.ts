import "server-only";
import { getServerEnv } from "@/lib/env.server";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly path: string,
    readonly body: string,
  ) {
    super(`API respondeu ${status} em ${path}`);
    this.name = "ApiError";
  }
}

/**
 * Chama o serviço NestJS.
 *
 * Toda escrita passa por aqui em vez de o web tocar o banco direto: validação,
 * histórico e regra de negócio vivem num lugar só. Duplicá-las no Next seria
 * garantir que as duas versões divergissem com o tempo.
 *
 * Sem cabeçalho de autenticação: não há sessão. A API roda ao lado, na mesma
 * máquina, e quem a protege é a rede — não um token que o próprio sistema
 * emitiria para si mesmo.
 */
export async function callApi<T>(
  path: string,
  init: { method?: string; body?: unknown } = {},
): Promise<T> {
  const response = await fetch(`${getServerEnv().API_INTERNAL_URL}${path}`, {
    method: init.method ?? "GET",
    cache: "no-store",
    headers: {
      accept: "application/json",
      ...(init.body ? { "content-type": "application/json" } : {}),
    },
    ...(init.body ? { body: JSON.stringify(init.body) } : {}),
  });

  if (!response.ok) {
    throw new ApiError(response.status, path, await response.text());
  }

  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}
