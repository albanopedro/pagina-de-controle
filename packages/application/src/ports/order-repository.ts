import type { Order } from "@sld/domain";

export type IngestedOrder = {
  id: string;
  /** `false` quando o pedido já existia — reprocessar webhook não duplica venda. */
  created: boolean;
  /** Status anterior, quando houve atualização. Permite reverter faturamento. */
  previousStatus?: string;
};

export interface OrderRepository {
  /**
   * Grava ou atualiza um pedido, idempotentemente por `(connectionId, externalId)`.
   *
   * Idempotência é requisito, não otimização: marketplaces reenviam webhooks, e
   * a reconciliação por varredura passa de novo pelos mesmos pedidos.
   */
  upsert(input: { connectionId: string; order: Order; raw?: unknown }): Promise<IngestedOrder>;
}
