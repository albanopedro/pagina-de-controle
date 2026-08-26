import { Money, Order, OrderItem, Product, type OrderStatus } from "@sld/domain";
import type { MlOrder } from "./mercado-livre.types";

const MARKETPLACE = "MERCADO_LIVRE" as const;

/**
 * Status do Mercado Livre → status do domínio.
 *
 * `payment_in_process` e `payment_required` contam como pendentes, não como
 * venda: o dinheiro ainda não entrou, e tratá-los como pagos inflaria o
 * faturamento do dia com pedidos que podem nunca se concretizar.
 */
const STATUS: Record<string, OrderStatus> = {
  confirmed: "PENDING",
  payment_required: "PENDING",
  payment_in_process: "PENDING",
  partially_paid: "PENDING",
  paid: "PAID",
  shipped: "SHIPPED",
  delivered: "DELIVERED",
  cancelled: "CANCELLED",
  invalid: "CANCELLED",
  refunded: "REFUNDED",
  partially_refunded: "REFUNDED",
};

export function mapOrderStatus(raw: string): OrderStatus {
  // Status desconhecido vira pendente: é o padrão conservador — não fatura,
  // e a próxima notificação corrige quando o pedido evoluir.
  return STATUS[raw.toLowerCase()] ?? "PENDING";
}

/** Reais → centavos, sem passar por aritmética de ponto flutuante acumulada. */
function toCents(amount: number): number {
  return Math.round(amount * 100);
}

/**
 * Converte o pedido do Mercado Livre em pedido de domínio.
 *
 * É a camada anticorrupção: daqui para dentro ninguém sabe que o ML chama
 * comissão de `sale_fee` nem que o total vem em reais decimais.
 */
export function toDomainOrder(raw: MlOrder): Order {
  const currency = raw.currency_id ?? "BRL";

  const items = raw.order_items.map((line) =>
    OrderItem.create({
      title: line.item.title ?? "Item sem título",
      quantity: line.quantity,
      unitPrice: Money.fromCents(toCents(line.unit_price), currency),
      ...(line.item.seller_sku ? { sku: line.item.seller_sku } : {}),
      ...(line.item.id ? { externalProductId: line.item.id } : {}),
      // Sem isto o ranking por categoria fica permanentemente vazio para o
      // Mercado Livre: o schema já validava `category_id`, o domínio já somava
      // categorias e o painel já existia na rotação da TV — só o mapeamento
      // faltava, então o painel simplesmente nunca aparecia.
      ...(line.item.category_id ? { category: line.item.category_id } : {}),
    }),
  );

  // A comissão vem por item; o pedido carrega o total.
  const feeCents = raw.order_items.reduce((total, line) => total + toCents(line.sale_fee ?? 0), 0);

  const buyerId = raw.buyer?.id;
  const paidAt = raw.date_closed ? new Date(raw.date_closed) : undefined;

  return Order.create({
    marketplaceId: MARKETPLACE,
    externalId: String(raw.id),
    status: mapOrderStatus(raw.status),
    grossAmount: Money.fromCents(toCents(raw.total_amount), currency),
    feeAmount: Money.fromCents(feeCents, currency),
    shippingAmount: Money.fromCents(toCents(raw.shipping?.cost ?? 0), currency),
    placedAt: new Date(raw.date_created),
    ...(paidAt && !Number.isNaN(paidAt.getTime()) ? { paidAt } : {}),
    ...(buyerId ? { customerExternalId: String(buyerId) } : {}),
    items,
  });
}

export function toDomainProduct(raw: {
  id: string;
  title: string;
  price: number;
  available_quantity: number;
  seller_custom_field?: string | null | undefined;
  category_id?: string | null | undefined;
  thumbnail?: string | null | undefined;
}): Product {
  return Product.create({
    marketplaceId: MARKETPLACE,
    externalId: raw.id,
    title: raw.title,
    price: Money.fromCents(toCents(raw.price)),
    stock: raw.available_quantity,
    ...(raw.seller_custom_field ? { sku: raw.seller_custom_field } : {}),
    ...(raw.category_id ? { category: raw.category_id } : {}),
    ...(raw.thumbnail ? { imageUrl: raw.thumbnail } : {}),
  });
}
