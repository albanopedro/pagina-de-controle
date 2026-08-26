import type { IngestedOrder, OrderRepository } from "@sld/application";
import type { Order } from "@sld/domain";
import type { Database } from "../prisma-client";
import { toDecimal } from "../decimal";
import { MissingCompanyContextError } from "../errors";
import { currentCompanyId } from "../tenant/tenant-context";

export class PrismaOrderRepository implements OrderRepository {
  constructor(private readonly db: Database) {}

  /**
   * Idempotente por `(connectionId, externalId)`.
   *
   * Não é otimização: marketplaces reenviam webhooks quando o ack demora, e a
   * reconciliação por varredura passa de novo pelos mesmos pedidos. Sem isto, o
   * faturamento do dia contaria a mesma venda várias vezes.
   *
   * Os itens são reescritos em bloco em vez de conciliados um a um — o pedido é
   * pequeno, e comparar item a item traria complexidade sem ganho.
   */
  async upsert({
    connectionId,
    order,
    raw,
  }: {
    connectionId: string;
    order: Order;
    raw?: unknown;
  }): Promise<IngestedOrder> {
    const companyId = currentCompanyId();
    if (!companyId) throw new MissingCompanyContextError("Ingestão de pedido");

    return this.db.$transaction(async (tx) => {
      const existing = await tx.order.findUnique({
        where: { connectionId_externalId: { connectionId, externalId: order.externalId } },
        select: { id: true, status: true },
      });

      const customerId = await this.resolveCustomer(tx, companyId, order);

      const data = {
        status: order.status,
        grossAmount: toDecimal(order.grossAmount.cents),
        feeAmount: toDecimal(order.feeAmount.cents),
        shippingAmount: toDecimal(order.shippingAmount.cents),
        netAmount: toDecimal(order.netAmount.cents),
        currency: order.grossAmount.currency,
        placedAt: order.placedAt,
        paidAt: order.paidAt ?? null,
        customerId,
        raw: (raw ?? undefined) as never,
      };

      const persisted = existing
        ? await tx.order.update({ where: { id: existing.id }, data, select: { id: true } })
        : await tx.order.create({
            data: {
              ...data,
              companyId,
              connectionId,
              marketplaceId: order.marketplaceId,
              externalId: order.externalId,
            },
            select: { id: true },
          });

      await tx.orderItem.deleteMany({ where: { orderId: persisted.id } });
      await tx.orderItem.createMany({
        data: order.items.map((item) => ({
          companyId,
          orderId: persisted.id,
          sku: item.sku ?? null,
          title: item.title,
          category: item.category ?? null,
          quantity: item.quantity,
          unitPrice: toDecimal(item.unitPrice.cents),
          totalPrice: toDecimal(item.totalPrice.cents),
        })),
      });

      return {
        id: persisted.id,
        created: !existing,
        ...(existing ? { previousStatus: existing.status } : {}),
      };
    });
  }

  /**
   * O comprador é criado sob demanda e guarda o mínimo: só o identificador do
   * marketplace. Nada de CPF, endereço ou telefone — a dashboard não precisa, e
   * guardar só aumentaria a superfície de LGPD.
   */
  private async resolveCustomer(
    tx: Parameters<Parameters<Database["$transaction"]>[0]>[0],
    companyId: string,
    order: Order,
  ): Promise<string | null> {
    const externalId = order.customerExternalId;
    if (!externalId) return null;

    const customer = await tx.customer.upsert({
      where: { companyId_externalId: { companyId, externalId } },
      create: { companyId, externalId },
      update: {},
      select: { id: true },
    });

    return customer.id;
  }
}
