import { callApi } from "@/lib/api-client";
import { getCompany } from "@/lib/company";
import { LiveTv } from "./live-tv";

export const dynamic = "force-dynamic";

/**
 * Modo TV.
 *
 * Sem token de dispositivo: a tela roda no mesmo computador do operador, numa
 * rede local. O token existia para autorizar um aparelho separado e poder
 * revogá-lo depois — não havendo aparelho separado, ele só somava um passo
 * entre abrir o endereço e ver os números.
 *
 * Moeda e fuso viajam como props porque a TV formata dinheiro e hora sem
 * consultar nada depois: o relógio precisa ser o do local, e o faturamento, na
 * moeda escolhida em Configurações. Som e rotação de painel idem: preferências
 * da empresa salvas em Configurações, aplicadas aqui na montagem.
 */
export default async function TvPage() {
  // As duas buscas são independentes — uma lê o Postgres, a outra chama a
  // API — e a página é `force-dynamic`: rodam em paralelo em vez de somar o
  // tempo de cada uma a cada carregamento.
  const [company, { saleSound, panelRotationSeconds }] = await Promise.all([
    getCompany(),
    callApi<{ saleSound: boolean; panelRotationSeconds: number }>("/settings"),
  ]);

  return (
    <LiveTv
      companyName={company.name}
      currency={company.currency}
      timeZone={company.timezone}
      saleSound={saleSound}
      panelRotationSeconds={panelRotationSeconds}
    />
  );
}
