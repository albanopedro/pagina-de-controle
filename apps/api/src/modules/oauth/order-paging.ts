import type {
  IngestMarketplaceOrder,
  MarketplaceConnection,
  MarketplaceProvider,
} from "@sld/application";

/**
 * Horizonte padrão de histórico de pedidos.
 *
 * Usado pelo backfill inicial (quantos dias trazer ao conectar) e pelo teto de
 * retrocesso da varredura periódica (quanto voltar no tempo depois de dias com
 * a máquina desligada). Uma constante só, para os dois nunca divergirem sobre o
 * que "30 dias de histórico" significa neste produto.
 */
export const ORDER_HISTORY_HORIZON_DAYS = 30;

/** Chave do lock por conexão. Compartilhada entre backfill e varredura de propósito: os dois consultam o mesmo endpoint do provider pela mesma conexão, e rodar juntos desperdiçaria chamada e embaralharia a paginação de cada um. */
export function connectionLockKey(connectionId: string): string {
  return `backfill:${connectionId}`;
}

export type PageOrdersOptions = {
  connectionId: string;
  connection: MarketplaceConnection;
  provider: MarketplaceProvider;
  ingest: IngestMarketplaceOrder;
  since: Date;
  maxPages: number;
  initialCursor?: string;
  /**
   * Chamado com o cursor de cada página concluída, antes de buscar a próxima.
   *
   * Só o backfill inicial usa isto: é o que torna um run interrompido
   * retomável, persistindo o progresso a cada página em vez de só ao final. A
   * varredura periódica não precisa — sua janela é curta o bastante para
   * refazer do zero na próxima passagem sem custo perceptível.
   */
  onPage?: (cursor: string) => Promise<void>;
};

/**
 * Pagina `listOrdersSince` até esgotar o cursor ou o teto de páginas,
 * ingerindo cada pedido pelo caso de uso de ingestão ao vivo.
 *
 * Mecanismo comum ao backfill inicial e à varredura periódica: os dois
 * consultam o mesmo endpoint do provider, da mesma forma. O que muda entre
 * eles — a janela de tempo, o teto de páginas, e se persistem cursor por
 * página — são parâmetros de chamada, não código mantido em duas cópias.
 */
export async function pageOrders(options: PageOrdersOptions): Promise<number> {
  const { connectionId, connection, provider, ingest, since, maxPages, onPage } = options;

  let cursor = options.initialCursor;
  let imported = 0;

  for (let page = 0; page < maxPages; page += 1) {
    const context = { ...connection, ...(cursor ? { cursor } : {}) };
    const result = await provider.listOrdersSince(since, context);

    for (const order of result.orders) {
      await ingest.execute({ kind: "order", connectionId, order });
      imported += 1;
    }

    if (!result.nextCursor) break;
    cursor = result.nextCursor;

    if (onPage) await onPage(cursor);
  }

  return imported;
}
