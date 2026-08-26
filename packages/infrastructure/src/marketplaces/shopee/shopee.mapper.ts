import { Money, Order, OrderItem, Product, type OrderStatus } from "@sld/domain";
import type { ShopeeOrder } from "./shopee.types";

/**
 * Status da Shopee → status do domínio.
 *
 * `IN_CANCEL` é pedido de cancelamento **em análise**: a venda ainda vale, e
 * tratá-la como cancelada tiraria faturamento que pode voltar. `TO_RETURN` é o
 * equivalente para devolução.
 */
const STATUS: Record<string, OrderStatus> = {
  UNPAID: "PENDING",
  READY_TO_SHIP: "PAID",
  PROCESSED: "PAID",
  RETRY_SHIP: "PAID",
  IN_CANCEL: "PAID",
  TO_RETURN: "PAID",
  SHIPPED: "SHIPPED",
  TO_CONFIRM_RECEIVE: "SHIPPED",
  COMPLETED: "DELIVERED",
  CANCELLED: "CANCELLED",
  INVOICE_PENDING: "PENDING",
};

export function toDomainStatus(shopeeStatus: string): OrderStatus {
  return STATUS[shopeeStatus] ?? "PENDING";
}

/** A Shopee entrega valores na unidade da moeda, não em centavos. */
function money(amount: number, currency: string): Money {
  return Money.fromCents(Math.round(amount * 100), currency);
}

export function toDomainOrder(raw: ShopeeOrder): Order {
  const currency = raw.currency || "BRL";

  const items = raw.item_list.map((item) =>
    OrderItem.create({
      title: item.item_name || "Item",
      quantity: item.model_quantity_purchased,
      unitPrice: money(item.model_discounted_price || item.model_original_price, currency),
      ...(item.item_sku ? { sku: item.item_sku } : {}),
      ...(item.item_id ? { externalProductId: String(item.item_id) } : {}),
    }),
  );

  // Pedido sem linha de item ainda é faturamento: o valor total existe. Um item
  // sintético mantém a invariante da entidade sem inventar produto.
  const resolved =
    items.length > 0
      ? items
      : [
          OrderItem.create({
            title: "Venda Shopee",
            quantity: 1,
            unitPrice: money(raw.total_amount, currency),
          }),
        ];

  const gross = money(raw.total_amount, currency);

  return Order.create({
    marketplaceId: "SHOPEE",
    externalId: raw.order_sn,
    status: toDomainStatus(raw.order_status),
    grossAmount: gross,
    // A comissão não vem no pedido: exige `get_escrow_detail`, uma chamada por
    // venda. Fica para quando houver tela que mostre margem — hoje ninguém lê.
    placedAt: new Date(raw.create_time * 1000),
    ...(raw.pay_time ? { paidAt: new Date(raw.pay_time * 1000) } : {}),
    ...(raw.buyer_user_id ? { customerExternalId: String(raw.buyer_user_id) } : {}),
    items: resolved,
  });
}

export function toDomainProduct(raw: {
  item_id: number;
  item_name: string;
  item_sku?: string | undefined;
  category_id?: number | undefined;
  image?: { image_url_list: string[] } | undefined;
  price_info: { current_price?: number | undefined }[];
  stock_info_v2?: { summary_info?: { total_available_stock: number } | undefined } | undefined;
}): Product {
  return Product.create({
    marketplaceId: "SHOPEE",
    externalId: String(raw.item_id),
    title: raw.item_name || `Anúncio ${raw.item_id}`,
    price: money(raw.price_info[0]?.current_price ?? 0, "BRL"),
    stock: raw.stock_info_v2?.summary_info?.total_available_stock ?? 0,
    ...(raw.item_sku ? { sku: raw.item_sku } : {}),
    ...(raw.category_id ? { category: String(raw.category_id) } : {}),
    ...(raw.image?.image_url_list[0] ? { imageUrl: raw.image.image_url_list[0] } : {}),
  });
}
