import { redirect } from "next/navigation";

/**
 * A raiz nunca foi pensada como tela — era só o diagnóstico de saúde da API
 * da Fase 3.1, deixado no lugar depois que o produto cresceu ao redor dele.
 * Quem digita o domínio nu, ou clica num favorito antigo, vai direto para o
 * resumo do dia, que é a tela que existe de verdade.
 */
export default function RootPage(): never {
  redirect("/overview");
}
